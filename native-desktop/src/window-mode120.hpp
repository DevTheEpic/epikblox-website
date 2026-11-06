#pragma once
#include <windows.h>
struct WindowMode120{
 bool fullscreen=false;WINDOWPLACEMENT saved{sizeof(WINDOWPLACEMENT)};LONG_PTR style=0;
 void start(HWND h){ShowWindow(h,SW_SHOWMAXIMIZED);}
 void fit(HWND h){if(!fullscreen||IsIconic(h))return;MONITORINFO monitor{sizeof(monitor)};if(GetMonitorInfoW(MonitorFromWindow(h,MONITOR_DEFAULTTONEAREST),&monitor))SetWindowPos(h,HWND_TOP,monitor.rcMonitor.left,monitor.rcMonitor.top,monitor.rcMonitor.right-monitor.rcMonitor.left,monitor.rcMonitor.bottom-monitor.rcMonitor.top,SWP_FRAMECHANGED|SWP_NOOWNERZORDER|SWP_NOACTIVATE);}
 bool set(HWND h,bool enabled,bool startup=false){
  if(enabled==fullscreen)return true;
  if(enabled){if(!GetWindowPlacement(h,&saved))return false;if(startup)saved.showCmd=SW_SHOWMAXIMIZED;style=GetWindowLongPtrW(h,GWL_STYLE);SetWindowLongPtrW(h,GWL_STYLE,style&~WS_OVERLAPPEDWINDOW);fullscreen=true;fit(h);}
  else{fullscreen=false;SetWindowLongPtrW(h,GWL_STYLE,style);SetWindowPlacement(h,&saved);SetWindowPos(h,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_NOOWNERZORDER);}
  return true;
 }
 void activate(HWND h){if(IsIconic(h)){ShowWindow(h,SW_RESTORE);fit(h);}SetForegroundWindow(h);}
};
constexpr UINT EPIK_FULLSCREEN120=WM_APP+120,EPIK_ACTIVATE120=WM_APP+121;
