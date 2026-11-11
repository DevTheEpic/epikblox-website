#ifndef EPIKBLOX_CLASSIC_WINDOW_H
#define EPIKBLOX_CLASSIC_WINDOW_H
#include <windows.h>
namespace ClassicWindow {
inline void enableDpi() {
    HMODULE user=GetModuleHandleW(L"user32.dll");
    typedef BOOL(WINAPI *DpiContext)(HANDLE);
    DpiContext enable=(DpiContext)GetProcAddress(user,"SetProcessDpiAwarenessContext");
    if(enable){enable((HANDLE)(INT_PTR)-4);return;}
    typedef BOOL(WINAPI *LegacyDpi)();
    LegacyDpi legacy=(LegacyDpi)GetProcAddress(user,"SetProcessDPIAware");if(legacy)legacy();
}
inline RECT restoreRect() {
    POINT at={0,0};GetCursorPos(&at);
    STARTUPINFOW startup={sizeof(startup)};GetStartupInfoW(&startup);
    if(startup.dwFlags&STARTF_USEPOSITION){POINT requested={(LONG)startup.dwX,(LONG)startup.dwY};
        if(MonitorFromPoint(requested,MONITOR_DEFAULTTONULL))at=requested;}
    MONITORINFO mon={sizeof(mon)};GetMonitorInfoW(MonitorFromPoint(at,MONITOR_DEFAULTTONEAREST),&mon);
    RECT r=mon.rcWork;LONG w=r.right-r.left,h=r.bottom-r.top;
    LONG rw=w*4/5,rh=h*4/5;
    r.left+=(w-rw)/2;r.top+=(h-rh)/2;r.right=r.left+rw;r.bottom=r.top+rh;return r;
}
inline void show(HWND window,int command) {
    if(command==SW_HIDE || command==SW_MINIMIZE || command==SW_SHOWMINIMIZED || command==SW_SHOWMINNOACTIVE) {
        ShowWindow(window,command);return;
    }
    ShowWindow(window,SW_SHOWMAXIMIZED);
    if(!IsZoomed(window))ShowWindow(window,SW_MAXIMIZE);
}
inline void dpiChanged(HWND window,LPARAM suggested) {
    if(!suggested || IsIconic(window))return;
    RECT r=*(RECT*)suggested;
    SetWindowPos(window,NULL,r.left,r.top,r.right-r.left,r.bottom-r.top,SWP_NOZORDER|SWP_NOACTIVATE);
}
inline void timing(const char* stage) {
    char file[MAX_PATH];DWORD count=GetEnvironmentVariableA("EPIKBLOX_STARTUP_LOG",file,MAX_PATH);
    if(!count || count>=MAX_PATH)return;
    HANDLE h=CreateFileA(file,FILE_APPEND_DATA,FILE_SHARE_READ|FILE_SHARE_WRITE,NULL,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
    if(h!=INVALID_HANDLE_VALUE){char row[180];int n=wsprintfA(row,"%lu %lu %s\r\n",GetCurrentProcessId(),GetTickCount(),stage);
        DWORD wrote;WriteFile(h,row,n,&wrote,NULL);CloseHandle(h);}
}
}
#endif
