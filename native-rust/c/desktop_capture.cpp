// Read the monitor's composited desktop independently of WGL/GL_BACK. Only the
// approved client rectangle is copied to a CPU-readable texture. This worker
// has no shared D3D context with the renderer and never draws to the screen.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <dwmapi.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <wrl/client.h>
#include <algorithm>
#include <new>
#include "desktop_capture.h"
using Microsoft::WRL::ComPtr;

extern "C" int64_t ep_desktop_qpc(void) {
    LARGE_INTEGER q{};
    QueryPerformanceCounter(&q);
    return q.QuadPart;
}
namespace {
// Out-of-context events are delivered on this worker's message queue. Treat
// transitory foreground/z-order/geometry activity during the read as uncertain,
// even if the foreground window is the game again by the final check.
thread_local uint64_t visibility_epoch=0;
void CALLBACK changed(HWINEVENTHOOK,DWORD event,HWND hwnd,LONG object,LONG child,DWORD,DWORD) {
    if(event==EVENT_SYSTEM_FOREGROUND){++visibility_epoch;return;}
    if(object!=OBJID_WINDOW || child!=CHILDID_SELF)return;
    DWORD root_pid=0;
    HWND root=hwnd?GetAncestor(hwnd,GA_ROOT):nullptr;
    if(root)GetWindowThreadProcessId(root,&root_pid);
    // Top-level changes can cover the game; changes to a child of our own
    // window can also cover it without changing foreground ownership.
    if(!root || root==hwnd || root_pid==GetCurrentProcessId())++visibility_epoch;
}
bool pump() {
    MSG msg{};
    for(unsigned i=0;i<256;++i){
        if(!PeekMessageW(&msg,nullptr,0,0,PM_REMOVE))return true;
        TranslateMessage(&msg);DispatchMessageW(&msg);
    }
    return false;
}
struct Capture {
    HWND window{};
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<IDXGIOutput1> output;
    ComPtr<IDXGIOutputDuplication> duplicate;
    ComPtr<ID3D11Texture2D> staging;
    HMONITOR monitor{};
    RECT display{};
    UINT width{}, height{};
    HWINEVENTHOOK foreground_hook{}, window_hook{};
    ~Capture(){
        if(foreground_hook)UnhookWinEvent(foreground_hook);
        if(window_hook)UnhookWinEvent(window_hook);
    }
};
int error(EpDesktopSample *s, int code, HRESULT hr=S_OK) {
    s->status=code; s->hr=hr; s->sampled_qpc=ep_desktop_qpc(); return code;
}
void begin(EpDesktopSample *s) {
    *s={};
    LARGE_INTEGER frequency{};
    QueryPerformanceFrequency(&frequency);
    s->qpc_frequency=frequency.QuadPart;
}
constexpr LONG INSET=16;
int reject(EpDesktopSample *s, int status, const char *gate, HRESULT hr=S_OK) {
    s->gate=gate;
    return error(s,status,hr);
}

// This exact rectangle is the only portion ever copied from the desktop.
// The rest of the exported canvas is written as opaque black.
RECT copied_rect(const RECT &client) {
    return {client.left+INSET,client.top+INSET,client.right-INSET,client.bottom-INSET};
}
int client_geometry(HWND hwnd, EpDesktopSample *s, RECT &client) {
    DWORD pid=0;
    if(!IsWindow(hwnd) || !GetWindowThreadProcessId(hwnd,&pid) || pid!=GetCurrentProcessId() ||
       GetAncestor(hwnd,GA_ROOT)!=hwnd)
        return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"target_identity");
    const bool minimized=IsIconic(hwnd)!=FALSE;
    s->foreground=GetForegroundWindow()==hwnd;s->maximized=IsZoomed(hwnd)!=FALSE;
    RECT local{};
    if(!GetClientRect(hwnd,&local)){
        if(minimized)return reject(s,EP_DESKTOP_MINIMIZED,"target_minimized");
        return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"get_client_rect",HRESULT_FROM_WIN32(GetLastError()));
    }
    POINT tl{local.left,local.top},br{local.right,local.bottom};
    if(!ClientToScreen(hwnd,&tl)||!ClientToScreen(hwnd,&br)){
        if(minimized)return reject(s,EP_DESKTOP_MINIMIZED,"target_minimized");
        return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"map_client_rect",HRESULT_FROM_WIN32(GetLastError()));
    }
    if(br.x<=tl.x || br.y<=tl.y){
        if(minimized)return reject(s,EP_DESKTOP_MINIMIZED,"target_minimized");
        return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"empty_client_rect");
    }
    client={tl.x,tl.y,br.x,br.y};
    s->client_known=1;s->left=tl.x;s->top=tl.y;s->width=br.x-tl.x;s->height=br.y-tl.y;
    if(minimized)return reject(s,EP_DESKTOP_MINIMIZED,"target_minimized");
    return EP_DESKTOP_OK;
}

int verify_target_region(HWND hwnd, const RECT &copied, LONG_PTR style, EpDesktopSample *s) {
    HRGN shape=CreateRectRgn(0,0,0,0);
    if(!shape)return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"target_region_query");
    const int kind=GetWindowRgn(hwnd,shape);
    int status=EP_DESKTOP_OK;
    if(kind!=ERROR){
        // A custom region is harmless if it contains EVERY source pixel.
        // RGN_DIFF detects interior holes even when all four corners are inside.
        RECT bounds{};
        if((style&WS_EX_LAYOUTRTL) || !GetWindowRect(hwnd,&bounds)){
            status=reject(s,EP_DESKTOP_OCCLUDED,"target_region_unverified");
        }else{
            HRGN uncovered=CreateRectRgn(copied.left-bounds.left,copied.top-bounds.top,
                copied.right-bounds.left,copied.bottom-bounds.top);
            int difference=uncovered?CombineRgn(uncovered,uncovered,shape,RGN_DIFF):ERROR;
            if(uncovered)DeleteObject(uncovered);
            if(difference!=NULLREGION)status=reject(s,EP_DESKTOP_OCCLUDED,
                difference==ERROR?"target_region_unverified":"target_region_exposes_capture");
        }
    }
    DeleteObject(shape);
    return status;
}

int intersecting_window(HWND window, const RECT &client, const RECT &copied,
                        bool child, EpDesktopSample *s) {
    RECT win{}, overlap{};
    if(!GetWindowRect(window,&win))return reject(s,EP_DESKTOP_OCCLUDED,
        child?"child_bounds_unknown":"higher_window_bounds_unknown",HRESULT_FROM_WIN32(GetLastError()));
    if(!IntersectRect(&overlap,&copied,&win))return EP_DESKTOP_OK;
    // Never record the blocker HWND/title/process, only the intersection with our own crop.
    s->overlap_x=overlap.left-client.left;s->overlap_y=overlap.top-client.top;
    s->overlap_w=overlap.right-overlap.left;s->overlap_h=overlap.bottom-overlap.top;
    return reject(s,EP_DESKTOP_OCCLUDED,child?"child_overlaps_capture":"higher_window_overlaps_capture");
}

int visibility(HWND hwnd, RECT *client, EpDesktopSample *s) {
    int status=client_geometry(hwnd,s,*client);if(status)return status;
    if(!IsWindowVisible(hwnd))return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"target_hidden");
    if(IsIconic(hwnd))return reject(s,EP_DESKTOP_MINIMIZED,"target_minimized");
    if(!s->foreground)return reject(s,EP_DESKTOP_UNFOCUSED,"foreground_changed");
    DWORD cloaked=0;
    HRESULT hr=DwmGetWindowAttribute(hwnd,DWMWA_CLOAKED,&cloaked,sizeof(cloaked));
    if(FAILED(hr))return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"target_cloak_query",hr);
    if(cloaked)return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"target_cloaked");
    SetLastError(ERROR_SUCCESS);
    LONG_PTR style=GetWindowLongPtrW(hwnd,GWL_EXSTYLE);
    const DWORD style_error=GetLastError();
    if(!style && style_error!=ERROR_SUCCESS)
        return reject(s,EP_DESKTOP_WINDOW_UNAVAILABLE,"target_style_query",HRESULT_FROM_WIN32(style_error));
    if(style&WS_EX_LAYERED)return reject(s,EP_DESKTOP_OCCLUDED,"target_layered");
    if(style&WS_EX_TRANSPARENT)return reject(s,EP_DESKTOP_OCCLUDED,"target_transparent");
    if(s->width<=2*INSET || s->height<=2*INSET)
        return reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"client_too_small");
    if(s->width>8192 || s->height>8192 || static_cast<uint64_t>(s->width)*s->height>8294400)
        return reject(s,EP_DESKTOP_TOO_LARGE,"client_size_limit");
    const RECT copied=copied_rect(*client);
    status=verify_target_region(hwnd,copied,style,s);if(status)return status;
    HWND above=GetTopWindow(nullptr);
    for(unsigned n=0;above && above!=hwnd && n<4096;++n,above=GetWindow(above,GW_HWNDNEXT)){
        if(!IsWindowVisible(above)||IsIconic(above))continue;
        DWORD hidden=0;
        if(SUCCEEDED(DwmGetWindowAttribute(above,DWMWA_CLOAKED,&hidden,sizeof(hidden)))&&hidden)continue;
        status=intersecting_window(above,*client,copied,false,s);if(status)return status;
    }
    if(above!=hwnd)return reject(s,EP_DESKTOP_OCCLUDED,"z_order_incomplete");
    HWND child=GetWindow(hwnd,GW_CHILD);
    for(unsigned n=0;child && n<4096;++n,child=GetWindow(child,GW_HWNDNEXT)){
        if(!IsWindowVisible(child))continue;
        status=intersecting_window(child,*client,copied,true,s);if(status)return status;
    }
    if(child)return reject(s,EP_DESKTOP_OCCLUDED,"child_scan_limit");
    return EP_DESKTOP_OK;
}
int open_output(Capture& c, EpDesktopSample *s) {
    RECT client{};s->phase="open_visibility";
    int valid=visibility(c.window,&client,s);if(valid)return valid;
    const RECT copied=copied_rect(client);
    c.monitor=MonitorFromRect(&copied,MONITOR_DEFAULTTONULL);
    if(!c.monitor)return reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"output_not_found");
    s->phase="open_output";
    ComPtr<IDXGIFactory1> factory;
    HRESULT hr=CreateDXGIFactory1(IID_PPV_ARGS(factory.GetAddressOf()));
    if(FAILED(hr))return reject(s,EP_DESKTOP_UNAVAILABLE,"create_dxgi_factory",hr);
    for(UINT i=0;i<64;++i){
        ComPtr<IDXGIAdapter1> adapter;
        hr=factory->EnumAdapters1(i,&adapter);
        if(hr==DXGI_ERROR_NOT_FOUND)break;
        if(FAILED(hr))return reject(s,EP_DESKTOP_UNAVAILABLE,"enum_adapters",hr);
        for(UINT j=0;j<64;++j){
            ComPtr<IDXGIOutput> out; DXGI_OUTPUT_DESC desc{};
            hr=adapter->EnumOutputs(j,&out);
            if(hr==DXGI_ERROR_NOT_FOUND)break;
            if(FAILED(hr))return reject(s,EP_DESKTOP_UNAVAILABLE,"enum_outputs",hr);
            if(FAILED(hr=out->GetDesc(&desc)))return reject(s,EP_DESKTOP_UNAVAILABLE,"output_description",hr);
            if(!desc.AttachedToDesktop || desc.Monitor!=c.monitor)continue;
            if(desc.Rotation!=DXGI_MODE_ROTATION_IDENTITY && desc.Rotation!=DXGI_MODE_ROTATION_UNSPECIFIED)
                return reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"output_rotation");
            c.display=desc.DesktopCoordinates;
            hr=D3D11CreateDevice(adapter.Get(),D3D_DRIVER_TYPE_UNKNOWN,nullptr,D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                nullptr,0,D3D11_SDK_VERSION,&c.device,nullptr,&c.context);
            if(FAILED(hr))return reject(s,EP_DESKTOP_UNAVAILABLE,"create_d3d_device",hr);
            if(FAILED(hr=out.As(&c.output)))return reject(s,EP_DESKTOP_UNAVAILABLE,"output1_interface",hr);
            if(FAILED(hr=c.output->DuplicateOutput(c.device.Get(),&c.duplicate)))
                return reject(s,EP_DESKTOP_UNAVAILABLE,"duplicate_output",hr);
            return EP_DESKTOP_OK;
        }
    }
    return reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"output_not_found");
}
struct FrameLease {
    IDXGIOutputDuplication *dup;
    ~FrameLease(){dup->ReleaseFrame();}
};
struct MapLease {
    ID3D11DeviceContext *context; ID3D11Texture2D *resource;
    ~MapLease(){context->Unmap(resource,0);}
};
}
extern "C" void *ep_desktop_create(uintptr_t handle,EpDesktopSample *s) {
    begin(s);s->phase="open_thread";
    // Match physical desktop duplication pixels at 125% and mixed scaling.
    using SetThreadDpi=HANDLE(WINAPI*)(HANDLE);
    auto setDpi=reinterpret_cast<SetThreadDpi>(GetProcAddress(GetModuleHandleW(L"user32.dll"),"SetThreadDpiAwarenessContext"));
    if(!setDpi||(!setDpi(reinterpret_cast<HANDLE>(-4))&&!setDpi(reinterpret_cast<HANDLE>(-3)))){
        reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"thread_dpi_context");return nullptr;
    }
    RECT client{};
    if(client_geometry(reinterpret_cast<HWND>(handle),s,client))return nullptr;
    auto c=new(std::nothrow) Capture();
    if(!c){reject(s,EP_DESKTOP_UNAVAILABLE,"worker_allocation",E_OUTOFMEMORY);return nullptr;}
    c->window=reinterpret_cast<HWND>(handle);
    c->foreground_hook=SetWinEventHook(EVENT_SYSTEM_FOREGROUND,EVENT_SYSTEM_FOREGROUND,nullptr,changed,0,0,WINEVENT_OUTOFCONTEXT);
    if(!c->foreground_hook){
        reject(s,EP_DESKTOP_UNAVAILABLE,"foreground_hook",HRESULT_FROM_WIN32(GetLastError()));delete c;return nullptr;
    }
    c->window_hook=SetWinEventHook(EVENT_OBJECT_CREATE,EVENT_OBJECT_LOCATIONCHANGE,nullptr,changed,0,0,WINEVENT_OUTOFCONTEXT);
    if(!c->window_hook){
        reject(s,EP_DESKTOP_UNAVAILABLE,"visibility_hook",HRESULT_FROM_WIN32(GetLastError()));delete c;return nullptr;
    }
    if(open_output(*c,s)!=EP_DESKTOP_OK){delete c;return nullptr;}
    return c;
}
extern "C" void ep_desktop_frame(void *state,int64_t request_qpc,EpDesktopAllocate allocate,void *target,EpDesktopSample *s){
    begin(s);
    auto& c=*static_cast<Capture*>(state);
    RECT client{},check{};
    s->phase="before_copy";
    int status=visibility(c.window,&client,s);if(status)return;
    if(!pump()){reject(s,EP_DESKTOP_GEOMETRY_CHANGED,"event_queue_busy");return;}
    const uint64_t epoch=visibility_epoch;
    // Pumping may have delivered an intervening visibility change. Validate again before acquisition.
    status=visibility(c.window,&check,s);if(status)return;
    if(!EqualRect(&check,&client)){reject(s,EP_DESKTOP_GEOMETRY_CHANGED,"client_moved");return;}
    const RECT copied=copied_rect(client);
    RECT clipped{};
    if(!IntersectRect(&clipped,&copied,&c.display)||!EqualRect(&clipped,&copied)||
       MonitorFromRect(&copied,MONITOR_DEFAULTTONULL)!=c.monitor){
        reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"copied_pixels_cross_output");return;
    }
    s->phase="acquire";
    const int64_t checked=ep_desktop_qpc();
    DXGI_OUTDUPL_FRAME_INFO info{}; ComPtr<IDXGIResource> resource;
    HRESULT hr=c.duplicate->AcquireNextFrame(24,&info,&resource);
    if(FAILED(hr)){
        reject(s,hr==DXGI_ERROR_WAIT_TIMEOUT?EP_DESKTOP_NO_UPDATE:hr==DXGI_ERROR_ACCESS_LOST?EP_DESKTOP_DISPLAY_CHANGED:EP_DESKTOP_UNAVAILABLE,"acquire_next_frame",hr);
        return;
    }
    FrameLease frame{c.duplicate.Get()};
    s->last_present_qpc=info.LastPresentTime.QuadPart;s->accumulated_frames=info.AccumulatedFrames;
    // Pointer-only frames and frames from before the target was eligible cannot
    // establish a new desktop presentation or prove which window owned old pixels.
    if(!s->last_present_qpc){reject(s,EP_DESKTOP_NO_UPDATE,"pointer_only_frame");return;}
    if(s->last_present_qpc<request_qpc || s->last_present_qpc<checked){reject(s,EP_DESKTOP_STALE,"frame_predates_request_or_eligibility");return;}
    if(info.ProtectedContentMaskedOut){reject(s,EP_DESKTOP_PROTECTED,"protected_content");return;}
    s->phase="gpu_copy";
    ComPtr<ID3D11Texture2D> texture;
    if(FAILED(hr=resource.As(&texture))){reject(s,EP_DESKTOP_UNAVAILABLE,"texture_interface",hr);return;}
    D3D11_TEXTURE2D_DESC source{};texture->GetDesc(&source);
    if(source.Format!=DXGI_FORMAT_B8G8R8A8_UNORM || source.Width!=static_cast<UINT>(c.display.right-c.display.left) ||
       source.Height!=static_cast<UINT>(c.display.bottom-c.display.top)){reject(s,EP_DESKTOP_UNSUPPORTED_DISPLAY,"source_dimensions_or_format");return;}
    const UINT w=static_cast<UINT>(s->width),h=static_cast<UINT>(s->height);
    if(c.width!=w||c.height!=h){
        D3D11_TEXTURE2D_DESC desc{};desc.Width=w;desc.Height=h;desc.MipLevels=1;desc.ArraySize=1;
        desc.Format=source.Format;desc.SampleDesc.Count=1;desc.Usage=D3D11_USAGE_STAGING;desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
        c.staging.Reset();c.width=c.height=0;
        if(FAILED(hr=c.device->CreateTexture2D(&desc,nullptr,&c.staging))){reject(s,EP_DESKTOP_UNAVAILABLE,"create_staging_texture",hr);return;}
        c.width=w;c.height=h;
    }
    // Suppress the thin client perimeter, including rounded corners of modern
    // windows. No desktop pixels outside the inset ever enter the staging copy.
    D3D11_BOX box{static_cast<UINT>(copied.left-c.display.left),static_cast<UINT>(copied.top-c.display.top),0,
        static_cast<UINT>(copied.right-c.display.left),static_cast<UINT>(copied.bottom-c.display.top),1};
    c.context->CopySubresourceRegion(c.staging.Get(),0,INSET,INSET,0,texture.Get(),0,&box);
    c.context->Flush();
    D3D11_MAPPED_SUBRESOURCE mapped{};
    const int64_t deadline=ep_desktop_qpc()+s->qpc_frequency/20;
    for(;;){
        hr=c.context->Map(c.staging.Get(),0,D3D11_MAP_READ,D3D11_MAP_FLAG_DO_NOT_WAIT,&mapped);
        if(hr!=DXGI_ERROR_WAS_STILL_DRAWING)break;
        if(ep_desktop_qpc()>=deadline){reject(s,EP_DESKTOP_READ_TIMEOUT,"map_timeout",hr);return;}
        Sleep(1);
    }
    if(FAILED(hr)){reject(s,EP_DESKTOP_UNAVAILABLE,"map_staging_texture",hr);return;}
    MapLease map{c.context.Get(),c.staging.Get()};
    s->phase="after_map";
    status=visibility(c.window,&check,s);if(status)return;
    if(!EqualRect(&client,&check)){reject(s,EP_DESKTOP_GEOMETRY_CHANGED,"client_moved");return;}
    if(!pump()||epoch!=visibility_epoch){reject(s,EP_DESKTOP_GEOMETRY_CHANGED,"window_event_during_copy");return;}
    // No desktop-sized CPU map or pixels from neighboring monitors/windows are written.
    auto bytes=allocate(target,4*w*h);
    if(!bytes){reject(s,EP_DESKTOP_TOO_LARGE,"pixel_allocation",E_OUTOFMEMORY);return;}
    for(UINT y=0;y<h;++y){
        auto src=static_cast<const uint8_t*>(mapped.pData)+y*mapped.RowPitch;
        auto dst=bytes+size_t(y)*w*4;
        for(UINT x=0;x<w;++x,src+=4,dst+=4){
            if(y<INSET||y>=h-INSET||x<INSET||x>=w-INSET){dst[0]=dst[1]=dst[2]=0;}
            else {dst[0]=src[2];dst[1]=src[1];dst[2]=src[0];}
            dst[3]=255;
        }
    }
    s->phase="after_copy";
    status=visibility(c.window,&check,s);if(status)return;
    if(!EqualRect(&client,&check)){reject(s,EP_DESKTOP_GEOMETRY_CHANGED,"client_moved");return;}
    if(!pump()||epoch!=visibility_epoch){reject(s,EP_DESKTOP_GEOMETRY_CHANGED,"window_event_during_copy");return;}
    s->gate="verified";
    error(s,EP_DESKTOP_OK);
}
extern "C" void ep_desktop_destroy(void *state){delete static_cast<Capture*>(state);}
