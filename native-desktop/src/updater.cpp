#include "process.hpp"
#include "platform.hpp"
#include <commctrl.h>
#include "app-identity129.hpp"
struct UpdateApp{
 HWND window=nullptr,label=nullptr,progress=nullptr,retry=nullptr;epikproc::Child worker;fs::path binaries,root;HANDLE parent=nullptr,mutex=nullptr;bool finished=false,failed=false,reopen=false;unsigned endTicks=0;
 void text(const std::string&s){SetWindowTextW(label,wide(s).c_str());}
 void start(){worker.close();failed=finished=reopen=false;endTicks=0;EnableWindow(retry,FALSE);text("Checking for updates…");if(!worker.start(binaries/L"EpikRuntime.exe",{binaries/L"updater.cjs"}))fail("The updater could not start. Reopen EpikBlox and retry.");}
 void fail(const std::string&s){failed=finished=true;reopen=false;text(s);EnableWindow(retry,TRUE);}
 void tick(){
  for(const auto&line:worker.drain()){auto m=json::parse(line,nullptr,false);if(!m.is_object())continue;auto type=m.value("type",std::string());
   if(type=="progress"){text(m.value("message",std::string("Updating…")));auto total=m.value("total",uint64_t(0)),n=m.value("received",uint64_t(0));SendMessageW(progress,PBM_SETPOS,total?WPARAM(std::min<uint64_t>(100,n*100/total)):0,0);}
   else if(type=="error")fail(m.value("message",std::string("Update failed. Try again.")));
   else if(type=="current"){finished=reopen=true;text("You have the latest EpikBlox client. Reopening…");}
   else if(type=="ready"){auto version=m.value("version",std::string());if(!std::regex_match(version,std::regex("(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})"))||!m.value("activated",false)){fail("The update could not be activated.");continue;}finished=reopen=true;text("Update complete. Reopening EpikBlox…");}
  }
  if(reopen&&(!parent||WaitForSingleObject(parent,0)==WAIT_OBJECT_0)){reopen=false;auto p=spawn(root/L"EpikBloxClient.exe",{});if(!p.handle){fail("The update is saved. Open EpikBlox from your shortcut.");return;}p.release();PostMessageW(window,WM_CLOSE,0,0);}
  if(!finished&&!worker.alive()&&++endTicks>=2)fail("The updater stopped. Retry when connected.");
 }
 void close(){worker.close();if(parent)CloseHandle(parent);if(mutex)CloseHandle(mutex);}
}up;
LRESULT CALLBACK updateProc(HWND h,UINT m,WPARAM w,LPARAM l){switch(m){case WM_TIMER:up.tick();return 0;case WM_COMMAND:if(LOWORD(w)==1)up.start();return 0;case WM_CLOSE:DestroyWindow(h);return 0;case WM_DESTROY:up.close();PostQuitMessage(0);return 0;}return DefWindowProcW(h,m,w,l);}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,LPWSTR,int show){CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);SetCurrentProcessExplicitAppUserModelID(epikidentity::id);SetProcessDPIAware();InitCommonControls();
 up.mutex=CreateMutexW(nullptr,FALSE,L"Local\\EpikBloxFileUpdate120");if(!up.mutex)return 1;if(GetLastError()==ERROR_ALREADY_EXISTS){if(auto w=FindWindowW(L"EpikBloxNativeUpdater117",nullptr))SetForegroundWindow(w);CloseHandle(up.mutex);return 0;}
 wchar_t exe[32768];GetModuleFileNameW(nullptr,exe,32768);up.binaries=fs::path(exe).parent_path();PWSTR local=nullptr;SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local);up.root=fs::path(take(local))/L"EpikBloxClient";
 int argc;auto argv=CommandLineToArgvW(GetCommandLineW(),&argc);if(argc==2){auto pid=wcstoul(argv[1],nullptr,10);if(pid)up.parent=OpenProcess(SYNCHRONIZE,FALSE,pid);}LocalFree(argv);
 WNDCLASSEXW wc={sizeof(wc)};wc.hInstance=instance;wc.lpfnWndProc=updateProc;wc.lpszClassName=L"EpikBloxNativeUpdater117";wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);RegisterClassExW(&wc);
 up.window=CreateWindowExW(0,wc.lpszClassName,L"Updating EpikBlox",WS_OVERLAPPED|WS_CAPTION|WS_SYSMENU|WS_MINIMIZEBOX,CW_USEDEFAULT,CW_USEDEFAULT,570,235,nullptr,nullptr,instance,nullptr);
 epikidentity::window(up.window,up.root);
 auto font=CreateFontW(-18,0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,DEFAULT_PITCH,L"Segoe UI");
 up.label=CreateWindowW(L"STATIC",L"Checking for updates…",WS_CHILD|WS_VISIBLE,24,26,510,62,up.window,nullptr,instance,nullptr);SendMessageW(up.label,WM_SETFONT,(WPARAM)font,TRUE);
 up.progress=CreateWindowExW(0,PROGRESS_CLASSW,nullptr,WS_CHILD|WS_VISIBLE,24,104,510,16,up.window,nullptr,instance,nullptr);
 up.retry=CreateWindowW(L"BUTTON",L"Retry",WS_CHILD|WS_VISIBLE|WS_DISABLED,430,144,104,34,up.window,(HMENU)1,instance,nullptr);SendMessageW(up.retry,WM_SETFONT,(WPARAM)font,TRUE);
 ShowWindow(up.window,show);SetTimer(up.window,1,100,nullptr);up.start();MSG m;while(GetMessageW(&m,nullptr,0,0)>0){TranslateMessage(&m);DispatchMessageW(&m);}DeleteObject(font);CoUninitialize();return 0;
}
