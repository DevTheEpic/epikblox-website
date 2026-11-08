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
    if(event==EVENT_SYSTEM_FOREGROUND || (object==OBJID_WINDOW && child==0 &&
        (!hwnd || !IsWindow(hwnd) || GetAncestor(hwnd,GA_ROOT)==hwnd)))++visibility_epoch;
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
int visibility(HWND hwnd, RECT *client) {
    DWORD pid=0;
    if(!IsWindow(hwnd) || !GetWindowThreadProcessId(hwnd,&pid) || pid!=GetCurrentProcessId()
          || GetAncestor(hwnd,GA_ROOT)!=hwnd || !IsWindowVisible(hwnd))return EP_DESKTOP_WINDOW_UNAVAILABLE;
    if(IsIconic(hwnd))return EP_DESKTOP_MINIMIZED;
    if(GetForegroundWindow()!=hwnd)return EP_DESKTOP_UNFOCUSED;
    DWORD cloaked=0;
    if(FAILED(DwmGetWindowAttribute(hwnd,DWMWA_CLOAKED,&cloaked,sizeof(cloaked)))||cloaked)return EP_DESKTOP_WINDOW_UNAVAILABLE;
    // Transparent/layered windows can reveal what's behind the game's rectangle.
    if(GetWindowLongPtrW(hwnd,GWL_EXSTYLE)&(WS_EX_LAYERED|WS_EX_TRANSPARENT))return EP_DESKTOP_OCCLUDED;
    HRGN shape=CreateRectRgn(0,0,0,0);
    if(!shape)return EP_DESKTOP_WINDOW_UNAVAILABLE;
    int region=GetWindowRgn(hwnd,shape); DeleteObject(shape);
    if(region!=ERROR)return EP_DESKTOP_OCCLUDED; // no custom window region is expected
    RECT local{};
    if(!GetClientRect(hwnd,&local))return EP_DESKTOP_WINDOW_UNAVAILABLE;
    POINT tl={local.left,local.top},br={local.right,local.bottom};
    if(!ClientToScreen(hwnd,&tl)||!ClientToScreen(hwnd,&br)||br.x<=tl.x||br.y<=tl.y)return EP_DESKTOP_WINDOW_UNAVAILABLE;
    *client={tl.x,tl.y,br.x,br.y};
    // A foreground window can still be covered by the taskbar, overlay or tooltip.
    // Reject even our own overlapping menus. Treat uncertain geometry as unavailable.
    HWND above=GetTopWindow(nullptr);
    for(unsigned n=0;above && above!=hwnd && n<4096;++n,above=GetWindow(above,GW_HWNDNEXT)){
        if(!IsWindowVisible(above)||IsIconic(above))continue;
        DWORD hidden=0;
        if(SUCCEEDED(DwmGetWindowAttribute(above,DWMWA_CLOAKED,&hidden,sizeof(hidden)))&&hidden)continue;
        RECT win{},intersection{};
        if(!GetWindowRect(above,&win))return EP_DESKTOP_OCCLUDED;
        if(IntersectRect(&intersection,client,&win))return EP_DESKTOP_OCCLUDED;
    }
    if(above!=hwnd)return EP_DESKTOP_OCCLUDED;
    // A child surface (for instance the sign-in UI) can replace game pixels.
    for(HWND child=GetWindow(hwnd,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT)){
        if(IsWindowVisible(child))return EP_DESKTOP_OCCLUDED;
    }
    return EP_DESKTOP_OK;
}
int open_output(Capture& c, EpDesktopSample *s) {
    RECT client{}; int valid=visibility(c.window,&client);
    if(valid)return error(s,valid);
    c.monitor=MonitorFromRect(&client,MONITOR_DEFAULTTONULL);
    ComPtr<IDXGIFactory1> factory;
    HRESULT hr=CreateDXGIFactory1(IID_PPV_ARGS(factory.GetAddressOf()));
    if(FAILED(hr))return error(s,EP_DESKTOP_UNAVAILABLE,hr);
    for(UINT i=0;i<64;++i){
        ComPtr<IDXGIAdapter1> adapter;
        hr=factory->EnumAdapters1(i,&adapter);
        if(hr==DXGI_ERROR_NOT_FOUND)break;
        if(FAILED(hr))return error(s,EP_DESKTOP_UNAVAILABLE,hr);
        for(UINT j=0;j<64;++j){
            ComPtr<IDXGIOutput> out; DXGI_OUTPUT_DESC desc{};
            hr=adapter->EnumOutputs(j,&out);
            if(hr==DXGI_ERROR_NOT_FOUND)break;
            if(FAILED(hr)||FAILED(hr=out->GetDesc(&desc)))return error(s,EP_DESKTOP_UNAVAILABLE,hr);
            if(!desc.AttachedToDesktop || desc.Monitor!=c.monitor)continue;
            if(desc.Rotation!=DXGI_MODE_ROTATION_IDENTITY && desc.Rotation!=DXGI_MODE_ROTATION_UNSPECIFIED)
                return error(s,EP_DESKTOP_UNSUPPORTED_DISPLAY);
            c.display=desc.DesktopCoordinates;
            hr=D3D11CreateDevice(adapter.Get(),D3D_DRIVER_TYPE_UNKNOWN,nullptr,D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                nullptr,0,D3D11_SDK_VERSION,&c.device,nullptr,&c.context);
            if(FAILED(hr)||FAILED(hr=out.As(&c.output))||FAILED(hr=c.output->DuplicateOutput(c.device.Get(),&c.duplicate)))
                return error(s,EP_DESKTOP_UNAVAILABLE,hr);
            return EP_DESKTOP_OK;
        }
    }
    return error(s,EP_DESKTOP_UNSUPPORTED_DISPLAY);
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
    begin(s);
    // Match physical desktop duplication pixels at 125% and mixed scaling.
    using SetThreadDpi=HANDLE(WINAPI*)(HANDLE);
    auto setDpi=reinterpret_cast<SetThreadDpi>(GetProcAddress(GetModuleHandleW(L"user32.dll"),"SetThreadDpiAwarenessContext"));
    if(!setDpi||(!setDpi(reinterpret_cast<HANDLE>(-4))&&!setDpi(reinterpret_cast<HANDLE>(-3)))){
        error(s,EP_DESKTOP_UNSUPPORTED_DISPLAY);return nullptr;
    }
    auto c=new(std::nothrow) Capture();
    if(!c){error(s,EP_DESKTOP_UNAVAILABLE,E_OUTOFMEMORY);return nullptr;}
    c->window=reinterpret_cast<HWND>(handle);
    c->foreground_hook=SetWinEventHook(EVENT_SYSTEM_FOREGROUND,EVENT_SYSTEM_FOREGROUND,nullptr,changed,0,0,WINEVENT_OUTOFCONTEXT);
    c->window_hook=SetWinEventHook(EVENT_OBJECT_CREATE,EVENT_OBJECT_LOCATIONCHANGE,nullptr,changed,0,0,WINEVENT_OUTOFCONTEXT);
    if(!c->foreground_hook || !c->window_hook){
        error(s,EP_DESKTOP_UNAVAILABLE,HRESULT_FROM_WIN32(GetLastError()));delete c;return nullptr;
    }
    if(open_output(*c,s)!=EP_DESKTOP_OK){delete c;return nullptr;}
    return c;
}
extern "C" void ep_desktop_frame(void *state,int64_t request_qpc,EpDesktopAllocate allocate,void *target,EpDesktopSample *s){
    begin(s);
    auto& c=*static_cast<Capture*>(state);
    if(!pump()){error(s,EP_DESKTOP_GEOMETRY_CHANGED);return;}
    const uint64_t epoch=visibility_epoch;
    RECT client{},check{}; int status=visibility(c.window,&client);
    if(status){error(s,status);return;}
    s->left=client.left;s->top=client.top;s->width=client.right-client.left;s->height=client.bottom-client.top;
    if(s->width>8192 || s->height>8192 || static_cast<uint64_t>(s->width)*s->height>8294400){
        error(s,EP_DESKTOP_TOO_LARGE);return;
    }
    RECT clipped{};
    if(!IntersectRect(&clipped,&client,&c.display)||!EqualRect(&clipped,&client)||
       MonitorFromRect(&client,MONITOR_DEFAULTTONULL)!=c.monitor){error(s,EP_DESKTOP_UNSUPPORTED_DISPLAY);return;}
    const int64_t checked=ep_desktop_qpc();
    DXGI_OUTDUPL_FRAME_INFO info{}; ComPtr<IDXGIResource> resource;
    HRESULT hr=c.duplicate->AcquireNextFrame(24,&info,&resource);
    if(FAILED(hr)){
        error(s,hr==DXGI_ERROR_WAIT_TIMEOUT?EP_DESKTOP_NO_UPDATE:hr==DXGI_ERROR_ACCESS_LOST?EP_DESKTOP_DISPLAY_CHANGED:EP_DESKTOP_UNAVAILABLE,hr);
        return;
    }
    FrameLease frame{c.duplicate.Get()};
    s->last_present_qpc=info.LastPresentTime.QuadPart;s->accumulated_frames=info.AccumulatedFrames;
    // Pointer-only frames and frames from before the target was eligible cannot
    // establish a new desktop presentation or prove which window owned old pixels.
    if(!s->last_present_qpc){error(s,EP_DESKTOP_NO_UPDATE);return;}
    if(s->last_present_qpc<request_qpc || s->last_present_qpc<checked){error(s,EP_DESKTOP_STALE);return;}
    if(info.ProtectedContentMaskedOut){error(s,EP_DESKTOP_PROTECTED);return;}
    ComPtr<ID3D11Texture2D> texture;
    if(FAILED(hr=resource.As(&texture))){error(s,EP_DESKTOP_UNAVAILABLE,hr);return;}
    D3D11_TEXTURE2D_DESC source{};texture->GetDesc(&source);
    if(source.Format!=DXGI_FORMAT_B8G8R8A8_UNORM || source.Width!=static_cast<UINT>(c.display.right-c.display.left) ||
       source.Height!=static_cast<UINT>(c.display.bottom-c.display.top)){error(s,EP_DESKTOP_UNSUPPORTED_DISPLAY);return;}
    const UINT w=static_cast<UINT>(s->width),h=static_cast<UINT>(s->height);
    if(c.width!=w||c.height!=h){
        D3D11_TEXTURE2D_DESC desc{};desc.Width=w;desc.Height=h;desc.MipLevels=1;desc.ArraySize=1;
        desc.Format=source.Format;desc.SampleDesc.Count=1;desc.Usage=D3D11_USAGE_STAGING;desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
        c.staging.Reset();c.width=c.height=0;
        if(FAILED(hr=c.device->CreateTexture2D(&desc,nullptr,&c.staging))){error(s,EP_DESKTOP_UNAVAILABLE,hr);return;}
        c.width=w;c.height=h;
    }
    // Suppress the thin client perimeter, including rounded corners of modern
    // windows. No desktop pixels outside the inset ever enter the staging copy.
    constexpr UINT inset=16;
    if(w<=2*inset || h<=2*inset){error(s,EP_DESKTOP_UNSUPPORTED_DISPLAY);return;}
    D3D11_BOX box{static_cast<UINT>(client.left-c.display.left)+inset,static_cast<UINT>(client.top-c.display.top)+inset,0,
        static_cast<UINT>(client.right-c.display.left)-inset,static_cast<UINT>(client.bottom-c.display.top)-inset,1};
    c.context->CopySubresourceRegion(c.staging.Get(),0,inset,inset,0,texture.Get(),0,&box);
    c.context->Flush();
    D3D11_MAPPED_SUBRESOURCE mapped{};
    const int64_t deadline=ep_desktop_qpc()+s->qpc_frequency/20;
    for(;;){
        hr=c.context->Map(c.staging.Get(),0,D3D11_MAP_READ,D3D11_MAP_FLAG_DO_NOT_WAIT,&mapped);
        if(hr!=DXGI_ERROR_WAS_STILL_DRAWING)break;
        if(ep_desktop_qpc()>=deadline){error(s,EP_DESKTOP_READ_TIMEOUT,hr);return;}
        Sleep(1);
    }
    if(FAILED(hr)){error(s,EP_DESKTOP_UNAVAILABLE,hr);return;}
    MapLease map{c.context.Get(),c.staging.Get()};
    status=visibility(c.window,&check);
    if(status||!EqualRect(&client,&check)||!pump()||epoch!=visibility_epoch){error(s,status?status:EP_DESKTOP_GEOMETRY_CHANGED);return;}
    // No desktop-sized CPU map or pixels from neighboring monitors/windows are written.
    auto bytes=allocate(target,4*w*h);
    if(!bytes){error(s,EP_DESKTOP_TOO_LARGE,E_OUTOFMEMORY);return;}
    for(UINT y=0;y<h;++y){
        auto src=static_cast<const uint8_t*>(mapped.pData)+y*mapped.RowPitch;
        auto dst=bytes+size_t(y)*w*4;
        for(UINT x=0;x<w;++x,src+=4,dst+=4){
            if(y<inset||y>=h-inset||x<inset||x>=w-inset){dst[0]=dst[1]=dst[2]=0;}
            else {dst[0]=src[2];dst[1]=src[1];dst[2]=src[0];}
            dst[3]=255;
        }
    }
    status=visibility(c.window,&check);
    if(status||!EqualRect(&client,&check)||!pump()||epoch!=visibility_epoch){error(s,status?status:EP_DESKTOP_GEOMETRY_CHANGED);return;}
    error(s,EP_DESKTOP_OK);
}
extern "C" void ep_desktop_destroy(void *state){delete static_cast<Capture*>(state);}
