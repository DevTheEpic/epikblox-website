#pragma once
#include <cstdint>
using HWND=void*;using UINT=unsigned;using LONG_PTR=int64_t;
struct RECT{int left,top,right,bottom;};struct POINT{int x,y;};struct WINDOWPLACEMENT{UINT length;UINT flags=0,showCmd=1;POINT ptMinPosition{},ptMaxPosition{};RECT rcNormalPosition{100,100,1380,940};};struct MONITORINFO{UINT cbSize;RECT rcMonitor{};};
constexpr UINT SW_SHOWMAXIMIZED=3,SW_RESTORE=9,WM_APP=0x8000,MONITOR_DEFAULTTONEAREST=2,SWP_FRAMECHANGED=32,SWP_NOOWNERZORDER=512,SWP_NOACTIVATE=16,SWP_NOMOVE=2,SWP_NOSIZE=1,SWP_NOZORDER=4;constexpr int GWL_STYLE=-16;constexpr LONG_PTR WS_OVERLAPPEDWINDOW=0x00cf0000;inline HWND HWND_TOP=nullptr;
inline bool minimized=false;inline LONG_PTR currentStyle=WS_OVERLAPPEDWINDOW;inline WINDOWPLACEMENT currentPlacement{sizeof(WINDOWPLACEMENT)};inline RECT monitorBounds{1920,0,3840,1080},actualBounds{};inline int restores=0,foregrounds=0;
inline bool IsIconic(HWND){return minimized;}inline HWND MonitorFromWindow(HWND h,UINT){return h;}inline bool GetMonitorInfoW(HWND,MONITORINFO*p){p->rcMonitor=monitorBounds;return true;}
inline bool GetWindowPlacement(HWND,WINDOWPLACEMENT*p){*p=currentPlacement;return true;}inline LONG_PTR GetWindowLongPtrW(HWND,int){return currentStyle;}inline void SetWindowLongPtrW(HWND,int,LONG_PTR s){currentStyle=s;}inline void SetWindowPlacement(HWND,const WINDOWPLACEMENT*p){currentPlacement=*p;}
inline void SetWindowPos(HWND,HWND,int x,int y,int width,int height,UINT flags){if(!(flags&SWP_NOMOVE)&&!(flags&SWP_NOSIZE))actualBounds={x,y,x+width,y+height};}
inline void ShowWindow(HWND,UINT command){if(command==SW_RESTORE)restores++;else currentPlacement.showCmd=command;minimized=false;}inline void SetForegroundWindow(HWND){foregrounds++;}
