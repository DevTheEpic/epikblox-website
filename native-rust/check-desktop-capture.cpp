// Focused standalone Win32 fixture. Run from an interactive desktop, no live game/accounts.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <thread>
#include <vector>
#include "c/desktop_capture.h"
static std::atomic<uint32_t> marker{0x5a691ead};
static std::atomic<unsigned> paints{0};
static LRESULT CALLBACK paint(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_PAINT){
        PAINTSTRUCT ps{}; HDC dc=BeginPaint(w,&ps);
        RECT client{};GetClientRect(w,&client);
        HBRUSH bg=CreateSolidBrush(RGB(24,95+(paints.fetch_add(1)%50),153));
        FillRect(dc,&client,bg);DeleteObject(bg);
        const bool prefix[]={true,false,true,true};
        const uint32_t token=marker.load();
        for(unsigned y=0;y<2;++y)for(unsigned x=0;x<36;++x){
            bool light=(x<4?prefix[x]:bool((token>>(x-4))&1))!=bool(y);
            RECT cell={LONG(16+6*x),LONG(16+6*y),LONG(22+6*x),LONG(22+6*y)};
            FillRect(dc,&cell,static_cast<HBRUSH>(GetStockObject(light?WHITE_BRUSH:BLACK_BRUSH)));
        }
        EndPaint(w,&ps);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
static unsigned char *allocate(void *v,uint32_t n){auto& p=*static_cast<std::vector<unsigned char>*>(v);p.resize(n);return p.data();}
static bool physical_client(HWND hwnd, RECT& rect) {
    RECT client{};
    if (!GetClientRect(hwnd,&client)) return false;
    POINT start{client.left,client.top}, end{client.right,client.bottom};
    if (!ClientToScreen(hwnd,&start) || !ClientToScreen(hwnd,&end)) return false;
    rect={start.x,start.y,end.x,end.y};
    return rect.right>rect.left && rect.bottom>rect.top;
}

static bool set_region(HWND hwnd, const RECT* screen_hole) {
    RECT outer{};
    if (!GetWindowRect(hwnd,&outer)) return false;
    HRGN full=CreateRectRgn(0,0,outer.right-outer.left,outer.bottom-outer.top);
    if (!full) return false;
    if (screen_hole) {
        HRGN hole=CreateRectRgn(screen_hole->left-outer.left,screen_hole->top-outer.top,
                                screen_hole->right-outer.left,screen_hole->bottom-outer.top);
        int kind=hole ? CombineRgn(full,full,hole,RGN_DIFF) : ERROR;
        if (hole) DeleteObject(hole);
        if (kind!=COMPLEXREGION) { DeleteObject(full); return false; }
    }
    // On success Windows owns the region and the test must not destroy it.
    if (!SetWindowRgn(hwnd,full,TRUE)) { DeleteObject(full); return false; }
    DwmFlush();
    HRGN observed=CreateRectRgn(0,0,0,0);
    if (!observed) return false;
    int actual=GetWindowRgn(hwnd,observed);
    bool verified=actual==SIMPLEREGION;
    if (screen_hole) {
        LONG center_x=(screen_hole->left+screen_hole->right)/2-outer.left;
        LONG center_y=(screen_hole->top+screen_hole->bottom)/2-outer.top;
        verified=actual==COMPLEXREGION && !PtInRegion(observed,center_x,center_y);
    }
    DeleteObject(observed);
    return verified;
}

static bool matches_geometry(const EpDesktopSample& sample, const RECT& expected) {
    return sample.left==expected.left && sample.top==expected.top &&
           sample.width==expected.right-expected.left && sample.height==expected.bottom-expected.top;
}

static unsigned char* unexpected_allocation(void* context, uint32_t) {
    *static_cast<bool*>(context)=true;
    return nullptr;
}

static bool refusal(const EpDesktopSample& sample, const RECT& expected, const char* gate) {
    std::printf("refused status=%d gate=%s phase=%s client=(%d,%d,%d,%d)\n",
        sample.status,sample.gate?sample.gate:"none",sample.phase?sample.phase:"none",
        sample.left,sample.top,sample.width,sample.height);
    return sample.status==EP_DESKTOP_OCCLUDED && matches_geometry(sample,expected) &&
           sample.gate && !std::strcmp(sample.gate,gate);
}

static bool refused_on_both_paths(HWND hwnd, void* live, const char* gate) {
    RECT expected{};
    if (!physical_client(hwnd,expected) || GetForegroundWindow()!=hwnd) return false;
    EpDesktopSample active{},startup{};
    bool allocated=false;
    ep_desktop_frame(live,ep_desktop_qpc(),unexpected_allocation,&allocated,&active);
    bool active_refused=refusal(active,expected,gate) && !allocated;
    auto opened=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&startup);
    bool startup_refused=!opened && refusal(startup,expected,gate);
    ep_desktop_destroy(opened);
    std::printf("guard output allocation attempted=%d\n",allocated);
    return active_refused && startup_refused;
}

static bool child_covers(HWND hwnd, HWND child, int x, int y) {
    POINT point{x,y};
    return ClientToScreen(child,&point) && GetForegroundWindow()==hwnd &&
           IsWindowVisible(child) && GetAncestor(child,GA_ROOT)==hwnd && WindowFromPoint(point)==child;
}

int main(){
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    WNDCLASSW wc{};wc.lpfnWndProc=paint;wc.hInstance=GetModuleHandleW(nullptr);wc.lpszClassName=L"EpikBloxDesktopCaptureFixture";
    if(!RegisterClassW(&wc))return 10;
    HWND hwnd=CreateWindowExW(0,wc.lpszClassName,L"EpikBlox compositor probe",WS_OVERLAPPEDWINDOW,
        40,60,560,360,nullptr,nullptr,wc.hInstance,nullptr);
    if(!hwnd)return 11;
    ShowWindow(hwnd,SW_MAXIMIZE);SetForegroundWindow(hwnd);UpdateWindow(hwnd);DwmFlush();
    RECT maximized_client{};
    if (!IsZoomed(hwnd) || GetForegroundWindow()!=hwnd || !physical_client(hwnd,maximized_client)) return 15;
    std::printf("maximized foreground physical client=(%ld,%ld,%ld,%ld)\n",maximized_client.left,
        maximized_client.top,maximized_client.right,maximized_client.bottom);
    // A rectangular target region fully contains the copied inset. The visible
    // child lies entirely in its black left perimeter. Both are safe to capture.
    if (!set_region(hwnd,nullptr)) return 12;
    HWND cover=CreateWindowExW(0,wc.lpszClassName,L"Occlusion fixture",WS_CHILD,
        3,70,8,42,hwnd,nullptr,wc.hInstance,nullptr);
    if (!cover || !SetWindowPos(cover,HWND_TOP,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW)) return 13;
    RedrawWindow(cover,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);
    DwmFlush();
    if (!child_covers(hwnd,cover,4,20)) return 14;
    std::atomic<bool> done{false};int result=20;
    std::thread worker([&]{
        EpDesktopSample sample{};
        auto cap=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&sample);
        if(!cap){
            // Fail a guard regression even if the hosted desktop may also lack DXGI.
            std::printf("desktop setup: status=%d gate=%s hr=0x%08x\n",sample.status,
                sample.gate?sample.gate:"none",unsigned(sample.hr));
            result=(sample.status==EP_DESKTOP_UNSUPPORTED_DISPLAY || sample.status==EP_DESKTOP_UNAVAILABLE)?77:15;
            done=true;return;
        }
        int64_t previous=0;
        for(const uint32_t token:{0x5a691eadu,0x9ca8e24bu}){
            const auto begin=ep_desktop_qpc();
            marker.store(token);
            std::vector<unsigned char> rgba;
            result=20;
            for(int attempt=0;attempt<50;++attempt){
                ep_desktop_frame(cap,begin,allocate,&rgba,&sample);
                if(sample.status!=EP_DESKTOP_OK)continue;
                if(!sample.client_known || !sample.foreground || !sample.maximized ||
                   !matches_geometry(sample,maximized_client)){result=21;break;}
                bool valid=true;uint32_t decoded=0;
                for(unsigned x=0;x<36;++x){
                    auto idx=[&](int y){return (size_t(y)*sample.width+19+6*x)*4;};
                    bool light=rgba[idx(19)]>240;
                    if(light!=(rgba[idx(25)]<12) || (x<4 && light!=bool((0xd>>x)&1))){valid=false;break;}
                    if(light&&x>=4)decoded|=uint32_t(1)<<(x-4);
                }
                if(!valid||decoded!=token)continue; // Another real composed frame; wait for our marker.
                if(sample.last_present_qpc<begin || sample.last_present_qpc<=previous || sample.sampled_qpc<sample.last_present_qpc){result=22;break;}
                RECT expected{};
                size_t border=(size_t(90)*sample.width+7)*4; // directly beneath the visible child
                if(!physical_client(hwnd,expected)||!matches_geometry(sample,expected)||
                   rgba[0]||rgba[1]||rgba[2]||rgba[border]||rgba[border+1]||rgba[border+2]){result=23;break;}
                previous=sample.last_present_qpc;result=0;break;
            }
            std::printf("DXGI probe result=%d status=%d hr=0x%08x present_qpc=%lld sample_qpc=%lld marker=%08x paints=%u\n",
                result,sample.status,unsigned(sample.hr),static_cast<long long>(sample.last_present_qpc),
                static_cast<long long>(sample.sampled_qpc),token,paints.load());
            if(result)break;
        }
        ep_desktop_destroy(cap);done=true;
    });
    while(!done){
        MSG msg{};while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}
        InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);Sleep(12);
    }
    worker.join();
    if(!result){
        EpDesktopSample before{};
        auto live=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&before);
        if(!live){std::printf("guard setup unavailable: status=%d\n",before.status);return 25;}
        // Move the same child into the copied area while the target remains foreground.
        if (!SetWindowPos(cover,HWND_TOP,160,80,80,60,SWP_NOACTIVATE|SWP_SHOWWINDOW)) result=25;
        RedrawWindow(cover,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);
        DwmFlush();
        if (!child_covers(hwnd,cover,40,30)) result=25;
        if (!result && !refused_on_both_paths(hwnd,live,"child_overlaps_capture")) result=26;
        DestroyWindow(cover);
        RECT client{};
        if (!result && physical_client(hwnd,client)) {
            // A real hole inside the client can expose pixels from other windows.
            RECT hole{client.left+200,client.top+100,client.left+232,client.top+128};
            if (!set_region(hwnd,&hole)) result=27;
            else if (!refused_on_both_paths(hwnd,live,"target_region_exposes_capture")) result=28;
        } else if (!result) result=27;
        SetWindowRgn(hwnd,nullptr,TRUE);
        ep_desktop_destroy(live);
    }
    if(!result){
        ShowWindow(hwnd,SW_RESTORE);UpdateWindow(hwnd);DwmFlush();
        RECT restored{};EpDesktopSample opened{};
        if(IsZoomed(hwnd) || !physical_client(hwnd,restored))result=29;
        else{
            auto cap=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&opened);
            if(!cap || !opened.client_known || opened.maximized || !matches_geometry(opened,restored))result=29;
            ep_desktop_destroy(cap);
        }
    }
    // Even a non-interactive/offline runner must refuse an explicitly minimized client.
    ShowWindow(hwnd,SW_MINIMIZE);
    EpDesktopSample s{};auto invalid=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&s);
    if(invalid || s.status!=EP_DESKTOP_MINIMIZED || !s.gate || std::strcmp(s.gate,"target_minimized")){
        ep_desktop_destroy(invalid);result=24;
    }
    std::printf("minimized status=%d\n",s.status);DestroyWindow(hwnd);return result;
}
