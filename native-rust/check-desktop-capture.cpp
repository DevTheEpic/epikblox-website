// Focused standalone Win32 fixture. Run from an interactive desktop, no live game/accounts.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <cstdio>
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
int main(){
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    WNDCLASSW wc{};wc.lpfnWndProc=paint;wc.hInstance=GetModuleHandleW(nullptr);wc.lpszClassName=L"EpikBloxDesktopCaptureFixture";
    if(!RegisterClassW(&wc))return 10;
    HWND hwnd=CreateWindowExW(0,wc.lpszClassName,L"EpikBlox compositor probe",WS_OVERLAPPEDWINDOW,
        40,60,560,360,nullptr,nullptr,wc.hInstance,nullptr);
    if(!hwnd)return 11;
    ShowWindow(hwnd,SW_SHOWNORMAL);SetForegroundWindow(hwnd);UpdateWindow(hwnd);
    std::atomic<bool> done{false};int result=20;
    std::thread worker([&]{
        EpDesktopSample sample{};
        auto cap=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&sample);
        if(!cap){std::printf("desktop unavailable: status=%d hr=0x%08x\n",sample.status,unsigned(sample.hr));result=77;done=true;return;}
        int64_t previous=0;
        for(const uint32_t token:{0x5a691eadu,0x9ca8e24bu}){
            const auto begin=ep_desktop_qpc();
            marker.store(token);
            std::vector<unsigned char> rgba;
            result=20;
            for(int attempt=0;attempt<50;++attempt){
                ep_desktop_frame(cap,begin,allocate,&rgba,&sample);
                if(sample.status!=EP_DESKTOP_OK)continue;
                bool valid=true;uint32_t decoded=0;
                for(unsigned x=0;x<36;++x){
                    auto idx=[&](int y){return (size_t(y)*sample.width+19+6*x)*4;};
                    bool light=rgba[idx(19)]>240;
                    if(light!=(rgba[idx(25)]<12) || (x<4 && light!=bool((0xd>>x)&1))){valid=false;break;}
                    if(light&&x>=4)decoded|=uint32_t(1)<<(x-4);
                }
                if(!valid||decoded!=token)continue; // Another real composed frame; wait for our marker.
                if(sample.last_present_qpc<begin || sample.last_present_qpc<=previous || sample.sampled_qpc<sample.last_present_qpc){result=22;break;}
                if(rgba[0]||rgba[1]||rgba[2]){result=23;break;}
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
        POINT pt={160,80};ClientToScreen(hwnd,&pt);
        HWND cover=CreateWindowExW(WS_EX_TOPMOST|WS_EX_NOACTIVATE,L"STATIC",L"Occlusion test",WS_POPUP|WS_VISIBLE,
            pt.x,pt.y,80,60,nullptr,nullptr,wc.hInstance,nullptr);
        if(!cover)return 25;
        SetWindowPos(cover,HWND_TOPMOST,pt.x,pt.y,80,60,SWP_SHOWWINDOW|SWP_NOACTIVATE);
        UpdateWindow(cover);
        EpDesktopSample occluded{};auto wrong=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&occluded);
        std::printf("occlusion status=%d\n",occluded.status);
        if(wrong || occluded.status!=EP_DESKTOP_OCCLUDED)result=26;
        ep_desktop_destroy(wrong);DestroyWindow(cover);
    }
    // Even a non-interactive/offline runner must refuse an explicitly minimized client.
    ShowWindow(hwnd,SW_MINIMIZE);
    EpDesktopSample s{};auto invalid=ep_desktop_create(reinterpret_cast<uintptr_t>(hwnd),&s);
    if(invalid || (s.status!=EP_DESKTOP_MINIMIZED && s.status!=EP_DESKTOP_WINDOW_UNAVAILABLE)){
        ep_desktop_destroy(invalid);result=24;
    }
    std::printf("minimized status=%d\n",s.status);DestroyWindow(hwnd);return result;
}
