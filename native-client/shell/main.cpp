#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <objbase.h>
#include <filesystem>
#include <fstream>
#include <functional>
#include <string>
#include <vector>
#include <chrono>
#include "vendor/WebView2.h"
#include "vendor/interface-ids.h"
#include "vendor/json.hpp"
#include "bridge.h"
using json=nlohmann::json; namespace fs=std::filesystem;
const std::wstring SITE=L"https://epikblox-website.justusguy421.workers.dev";
const std::string VERSION="0.2.2";
std::wstring wide(const std::string&s){if(s.empty())return {};int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),(int)s.size(),nullptr,0);if(!n)return {};std::wstring r(n,0);MultiByteToWideChar(CP_UTF8,0,s.data(),(int)s.size(),r.data(),n);return r;}
std::string utf8(const std::wstring&s){if(s.empty())return {};int n=WideCharToMultiByte(CP_UTF8,0,s.data(),(int)s.size(),nullptr,0,nullptr,nullptr);std::string r(n,0);WideCharToMultiByte(CP_UTF8,0,s.data(),(int)s.size(),r.data(),n,nullptr,nullptr);return r;}
std::wstring take(LPWSTR p){std::wstring v=p?p:L"";CoTaskMemFree(p);return v;}
bool site(const std::wstring&u){return u==SITE||u.rfind(SITE+L"/",0)==0;}
bool web(const std::wstring&u){return u.rfind(L"https://",0)==0||u.rfind(L"http://",0)==0;}
std::wstring quote(const std::wstring&s){std::wstring r=L"\"";size_t slashes=0;for(wchar_t c:s){if(c==L'\\'){slashes++;continue;}if(c==L'"')r.append(slashes*2+1,L'\\');else r.append(slashes,L'\\');slashes=0;r+=c;}r.append(slashes*2,L'\\');return r+L"\"";}
std::wstring unique(){GUID id;CoCreateGuid(&id);wchar_t b[40];StringFromGUID2(id,b,40);return std::wstring(b+1,36);}
json readJSON(const fs::path&p){try{if(!fs::exists(p)||fs::file_size(p)>65536)return {};std::ifstream f(p,std::ios::binary);return json::parse(f);}catch(...){return {};}}
bool writeJSON(const fs::path&p,const json&value){try{auto temp=p;temp+=L".tmp";{std::ofstream f(temp,std::ios::binary);if(!f)return false;f<<value.dump();if(!f)return false;}return MoveFileExW(temp.c_str(),p.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)!=0;}catch(...){return false;}}
template<class T>struct Ptr{T*p=nullptr;Ptr()=default;explicit Ptr(T*v):p(v){}Ptr(const Ptr&)=delete;Ptr(Ptr&&v):p(v.p){v.p=nullptr;}~Ptr(){if(p)p->Release();}T*get()const{return p;}T*operator->()const{return p;}T**out(){if(p)p->Release();p=nullptr;return&p;}explicit operator bool()const{return p!=nullptr;}};
template<class T,class...Args>struct Handler final:T{LONG refs=1;std::function<HRESULT(Args...)> fn;explicit Handler(std::function<HRESULT(Args...)>f):fn(std::move(f)){}HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void**out)override{if(!out)return E_POINTER;*out=nullptr;if(id==IID_IUnknown||id==interface_id<T>()){*out=static_cast<T*>(this);AddRef();return S_OK;}return E_NOINTERFACE;}ULONG STDMETHODCALLTYPE AddRef()override{return InterlockedIncrement(&refs);}ULONG STDMETHODCALLTYPE Release()override{ULONG n=InterlockedDecrement(&refs);if(!n)delete this;return n;}HRESULT STDMETHODCALLTYPE Invoke(Args...args)override{return fn(args...);}};
template<class T,class...Args,class F>Ptr<T> cb(F f){return Ptr<T>(new Handler<T,Args...>(std::function<HRESULT(Args...)>(f)));}
template<class T,class U>Ptr<T> query(U*source){T*out=nullptr;source->QueryInterface(interface_id<T>(),reinterpret_cast<void**>(&out));return Ptr<T>(out);}
struct Process{HANDLE handle=nullptr;DWORD id=0;bool active()const{return handle&&WaitForSingleObject(handle,0)==WAIT_TIMEOUT;}void release(){if(handle)CloseHandle(handle);handle=nullptr;id=0;}};
Process spawn(const fs::path&exe,const std::vector<std::wstring>&args,bool hidden=false){std::wstring command=quote(exe.wstring());for(const auto&a:args)command+=L" "+quote(a);STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={};si.dwFlags=STARTF_USESHOWWINDOW;si.wShowWindow=hidden?SW_HIDE:SW_SHOWNORMAL;Process out;if(CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,FALSE,hidden?CREATE_NO_WINDOW:0,nullptr,exe.parent_path().c_str(),&si,&pi)){CloseHandle(pi.hThread);out={pi.hProcess,pi.dwProcessId};}return out;}
struct App{
 HWND window=nullptr;Ptr<ICoreWebView2Controller>controller;Ptr<ICoreWebView2>view;HMODULE loader=nullptr;
 fs::path binaries,engine,data,activity,gameFile,stateFile,commandFile,checkFile;Process game,checker,runtime,presence;
 json update={{"phase","idle"},{"version",VERSION},{"message","Updates are checked automatically."}},gameInfo;
 bool enabled=true,startingRuntime=false,ready=false,checking=false;ULONGLONG checkAt=0,checkDeadline=0;std::wstring pendingURI;std::string lastGameState;
 void post(const json&v){if(view&&ready)view->PostWebMessageAsJson(wide(v.dump()).c_str());}
 void reply(int id,const json&v){post({{"kind","response"},{"id",id},{"ok",true},{"value",v}});}
 void error(int id,const std::string&s){post({{"kind","response"},{"id",id},{"ok",false},{"error",s}});}
 void updateState(const std::string&phase,const std::string&message){update["phase"]=phase;update["message"]=message;post({{"kind","update"},{"state",update}});}
 void activityState(const std::string&details,const std::string&url=""){
  json a={{"type",0},{"details",details.substr(0,128)},{"timestamps",{{"start",std::time(nullptr)}}}};
  if(url.rfind("/games/",0)==0)a["buttons"]=json::array({{{"label","View game"},{"url",utf8(SITE)+url}}});
  writeJSON(activity,enabled?a:json(nullptr));
 }
 void startPresence(){if(!enabled||presence.active())return;presence.release();presence=spawn(binaries/L"EpikPresence.exe",{std::to_wstring(GetCurrentProcessId()),activity.wstring()},true);}
 std::string presenceStatus(){if(!enabled)return "Disabled";std::ifstream f(activity.wstring()+L".status");std::string text;std::getline(f,text);return text.empty()?"Waiting for Discord desktop":text.substr(0,120);}
 void showGame(bool visible){if(!game.active())return;struct State{DWORD pid;bool visible;}state{game.id,visible};EnumWindows([](HWND h,LPARAM p)->BOOL{auto*s=reinterpret_cast<State*>(p);DWORD pid;GetWindowThreadProcessId(h,&pid);if(pid==s->pid){ShowWindow(h,s->visible?SW_RESTORE:SW_HIDE);if(s->visible)SetForegroundWindow(h);}return TRUE;},reinterpret_cast<LPARAM>(&state));if(visible){writeJSON(commandFile,{{"command","resume"}});ShowWindow(window,SW_HIDE);}else{ShowWindow(window,SW_RESTORE);SetForegroundWindow(window);}}
 void stopGame(){if(game.active())EnumWindows([](HWND h,LPARAM p)->BOOL{DWORD pid;GetWindowThreadProcessId(h,&pid);if(pid==static_cast<DWORD>(p))PostMessageW(h,WM_CLOSE,0,0);return TRUE;},static_cast<LPARAM>(game.id));}
 void launch(const json&body,int requestId){
  if(checking&&update.value("phase","")=="installing"){error(requestId,"An update is being installed.");return;}
  if(game.active()){stopGame();error(requestId,"Closing the previous game. Press Play again in a moment.");return;}
  try{auto g=body.at("game"),t=body.at("ticket");std::string id=g.at("gameId"),token=t.at("token"),server=t.at("server");
   if(id.empty()||id.size()>90||id.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-:")!=std::string::npos||token.empty()||token.size()>8192||server!="wss://epikblox-website.onrender.com")throw std::runtime_error("Invalid session response.");
   gameFile=data/(L"session-"+unique()+L".json");stateFile=gameFile.wstring()+L".state";commandFile=gameFile.wstring()+L".command";lastGameState.clear();gameInfo=g;
   if(!writeJSON(gameFile,{{"game",g},{"ticket",t},{"hosted",true}}))throw std::runtime_error("Could not prepare game session.");
   game.release();game=spawn(engine,{L"--",L"--game",L"--ticket-file",gameFile.wstring()});
   if(!game.handle){DeleteFileW(gameFile.c_str());throw std::runtime_error("The game could not start. Repair the app installation.");}
   activityState("Joining "+g.value("name",std::string("game")));reply(requestId,{{"started",true}});ShowWindow(window,SW_HIDE);
  }catch(const std::exception&e){error(requestId,e.what());}
 }
 void check(){if(checking)return;checkFile=data/(L"update-"+unique()+L".json");checker.release();checker=spawn(engine,{L"--headless",L"--",L"--shell-check",checkFile.wstring()},true);
  if(!checker.handle){updateState("error","Could not start the update check.");return;}checking=true;checkDeadline=GetTickCount64()+45000;updateState("checking","Checking for updates…");}
 void install(){if(update.value("phase","")!="ready")return;stopGame();auto process=spawn(engine,{L"--",L"--updater"});if(!process.handle){updateState("error","Could not open the updater. Try again.");return;}process.release();updateState("installing","Installing update…");PostMessageW(window,WM_CLOSE,0,0);}
 void onMessage(const json&m){int id=m.value("id",0);std::string action=m.value("action","");
  if(action=="update-state")reply(id,update);
  else if(action=="update-check"){check();reply(id,update);}
  else if(action=="update-install"){reply(id,update);install();}
  else if(action=="presence-state")reply(id,{{"enabled",enabled},{"status",presenceStatus()},{"playing",game.active()}});
  else if(action=="presence-set"&&m.contains("enabled")&&m["enabled"].is_boolean()){enabled=m["enabled"];writeJSON(data/L"preferences.json",{{"discord",enabled}});activityState(game.active()?"Playing "+gameInfo.value("name",std::string("game")):"Browsing games",gameInfo.value("url",std::string()));startPresence();reply(id,{{"status",presenceStatus()}});}
  else if(action=="launch-game")launch(m,id);
  else if(action=="resume-game"){reply(id,{{"playing",game.active()}});showGame(true);}
  else error(id,"Unsupported app action.");
 }
 bool gameURL(const std::wstring&url){if(url.rfind(L"epikblox://play",0)==0)return true;if(!site(url))return false;auto path=url.substr(SITE.size());return path.rfind(L"/play/",0)==0||path.rfind(L"/new/play/",0)==0;}
 void openURI(const std::wstring&uri){if(uri.size()>512)return;ShowWindow(window,SW_RESTORE);SetForegroundWindow(window);if(gameURL(uri)){pendingURI=uri;if(ready){post({{"kind","launch"},{"uri",utf8(uri)}});pendingURI.clear();}}else if(site(uri)&&view)view->Navigate(uri.c_str());}
 void resize(){if(controller){RECT r;GetClientRect(window,&r);controller->put_Bounds(r);}}
 void initialize(){
  using Create=HRESULT(STDAPICALLTYPE*)(PCWSTR,PCWSTR,ICoreWebView2EnvironmentOptions*,ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);
  if(!loader)loader=LoadLibraryExW((binaries/L"WebView2Loader.dll").c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
  auto create=loader?reinterpret_cast<Create>(GetProcAddress(loader,"CreateCoreWebView2EnvironmentWithOptions")):nullptr;
  if(!create){MessageBoxW(window,L"The app files are incomplete. Run the EpikBlox installer to repair them.",L"EpikBlox",MB_ICONERROR);PostMessageW(window,WM_CLOSE,0,0);return;}
  HRESULT hr=create(nullptr,(data/L"WebView2").c_str(),nullptr,cb<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,HRESULT,ICoreWebView2Environment*>([this](HRESULT hr,ICoreWebView2Environment*env)->HRESULT{
   if(!IsWindow(window))return S_OK;if(FAILED(hr)||!env){runtimeFailure(hr);return S_OK;}
   env->CreateCoreWebView2Controller(window,cb<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,HRESULT,ICoreWebView2Controller*>([this](HRESULT hr,ICoreWebView2Controller*c)->HRESULT{
    if(!IsWindow(window))return S_OK;if(FAILED(hr)||!c){runtimeFailure(hr);return S_OK;}c->AddRef();controller.p=c;c->get_CoreWebView2(view.out());configure();return S_OK;
   }).get());return S_OK;
  }).get());if(FAILED(hr))runtimeFailure(hr);
 }
 void runtimeFailure(HRESULT hr){
  if(hr==HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)&&!startingRuntime&&fs::exists(binaries/L"MicrosoftEdgeWebview2Setup.exe")){
   startingRuntime=true;runtime=spawn(binaries/L"MicrosoftEdgeWebview2Setup.exe",{L"/silent",L"/install"},true);SetWindowTextW(window,L"EpikBlox — Installing page renderer…");InvalidateRect(window,nullptr,TRUE);if(runtime.handle)return;
  }
  MessageBoxW(window,L"The page renderer could not start. Install Microsoft Edge WebView2 Runtime and reopen EpikBlox. Your account and games are unchanged.",L"EpikBlox",MB_ICONERROR);PostMessageW(window,WM_CLOSE,0,0);
 }
 void configure(){
  Ptr<ICoreWebView2Settings>settings;view->get_Settings(settings.out());settings->put_AreDefaultContextMenusEnabled(FALSE);settings->put_AreDevToolsEnabled(FALSE);settings->put_IsStatusBarEnabled(FALSE);settings->put_AreHostObjectsAllowed(FALSE);
  auto s2=query<ICoreWebView2Settings2>(settings.get());if(s2){LPWSTR ua=nullptr;s2->get_UserAgent(&ua);std::wstring agent=take(ua)+L" EpikbloxApp/Desktop/1.290.11421 EpikbloxNative/0.2.2";s2->put_UserAgent(agent.c_str());}
  auto s4=query<ICoreWebView2Settings4>(settings.get());if(s4){s4->put_IsPasswordAutosaveEnabled(FALSE);s4->put_IsGeneralAutofillEnabled(FALSE);}
  EventRegistrationToken token;
  view->add_NavigationStarting(cb<ICoreWebView2NavigationStartingEventHandler,ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs*>([this](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs*a)->HRESULT{
   LPWSTR p=nullptr;a->get_Uri(&p);std::wstring u=take(p);
   if(gameURL(u)){a->put_Cancel(TRUE);openURI(u);return S_OK;}
   if(!site(u)){a->put_Cancel(TRUE);if(web(u))ShellExecuteW(window,L"open",u.c_str(),nullptr,nullptr,SW_SHOWNORMAL);return S_OK;}
   if(u.find(L"/logout")!=std::wstring::npos){stopGame();pendingURI.clear();}ready=false;return S_OK;
  }).get(),&token);
  view->add_NavigationCompleted(cb<ICoreWebView2NavigationCompletedEventHandler,ICoreWebView2*,ICoreWebView2NavigationCompletedEventArgs*>([this](ICoreWebView2*,ICoreWebView2NavigationCompletedEventArgs*a)->HRESULT{
   BOOL success=FALSE;a->get_IsSuccess(&success);if(!success){if(MessageBoxW(window,L"Could not load EpikBlox. Check your connection and retry.",L"EpikBlox",MB_RETRYCANCEL|MB_ICONWARNING)==IDRETRY)view->Navigate((SITE+L"/new/games/").c_str());return S_OK;}
   ready=true;if(!pendingURI.empty()){post({{"kind","launch"},{"uri",utf8(pendingURI)}});pendingURI.clear();}post({{"kind","update"},{"state",update}});return S_OK;
  }).get(),&token);
  view->add_WebMessageReceived(cb<ICoreWebView2WebMessageReceivedEventHandler,ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs*>([this](ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs*a)->HRESULT{
   LPWSTR p=nullptr;a->get_Source(&p);if(!site(take(p)))return S_OK;a->get_WebMessageAsJson(&p);std::wstring raw=take(p);if(raw.size()>32768)return S_OK;try{auto m=json::parse(utf8(raw));if(m.is_object())onMessage(m);}catch(...){}return S_OK;
  }).get(),&token);
  view->add_NewWindowRequested(cb<ICoreWebView2NewWindowRequestedEventHandler,ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs*>([this](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs*a)->HRESULT{
   a->put_Handled(TRUE);LPWSTR p=nullptr;a->get_Uri(&p);std::wstring u=take(p);if(site(u)||gameURL(u))openURI(u);else if(web(u))ShellExecuteW(window,L"open",u.c_str(),nullptr,nullptr,SW_SHOWNORMAL);return S_OK;
  }).get(),&token);
  view->add_PermissionRequested(cb<ICoreWebView2PermissionRequestedEventHandler,ICoreWebView2*,ICoreWebView2PermissionRequestedEventArgs*>([](ICoreWebView2*,ICoreWebView2PermissionRequestedEventArgs*a)->HRESULT{a->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);return S_OK;}).get(),&token);
  resize();view->AddScriptToExecuteOnDocumentCreated(wide(BRIDGE_JS).c_str(),cb<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler,HRESULT,LPCWSTR>([this](HRESULT hr,LPCWSTR)->HRESULT{
   if(FAILED(hr)){MessageBoxW(window,L"Could not initialize app controls. Reopen EpikBlox.",L"EpikBlox",MB_ICONERROR);return S_OK;}
   view->Navigate((SITE+L"/new/games/").c_str());return S_OK;
  }).get());
 }
 void tick(){
  if(runtime.handle&&!runtime.active()){DWORD code=0;GetExitCodeProcess(runtime.handle,&code);runtime.release();SetWindowTextW(window,L"EpikBlox");if(code==0)initialize();else runtimeFailure(E_FAIL);}
  if(checking&&(fs::exists(checkFile)||!checker.active()||GetTickCount64()>checkDeadline)){
   auto result=readJSON(checkFile);DeleteFileW(checkFile.c_str());checker.release();checking=false;checkAt=GetTickCount64()+15*60*1000;
   if(result.value("available",false)){update["available"]=result.value("version",std::string());updateState("ready","Update found. Opening the installer…");install();}
   else updateState(result.value("ok",false)?"current":"error",result.value("message",std::string("Update check could not connect. Try again later.")));
  }
  if(ready&&!checking&&GetTickCount64()>=checkAt)check();
  if(game.handle){auto state=readJSON(stateFile);std::string signature=state.dump();
   if(!state.empty()&&signature!=lastGameState){lastGameState=signature;auto request=state.value("request",std::string());
    if(request=="settings"){showGame(false);view->Navigate((SITE+L"/new/account/").c_str());}
    else if(request=="home"){stopGame();view->Navigate((SITE+L"/new/games/").c_str());}
    else if(request=="rejoin"){stopGame();pendingURI=SITE+wide(state.value("path",std::string("/games/")));}
    else if(state.value("status",std::string())=="playing")activityState("Playing "+gameInfo.value("name",std::string("game")),gameInfo.value("url",std::string()));
   }
   if(!game.active()){game.release();DeleteFileW(gameFile.c_str());DeleteFileW(stateFile.c_str());DeleteFileW(commandFile.c_str());ShowWindow(window,SW_RESTORE);SetForegroundWindow(window);activityState("Browsing games");post({{"kind","resume-available"},{"available",false}});if(!pendingURI.empty())openURI(pendingURI);}
  }
 }
 void close(){writeJSON(activity,nullptr);stopGame();game.release();checker.release();runtime.release();presence.release();if(controller)controller->Close();}
}app;
LRESULT CALLBACK windowProc(HWND hwnd,UINT message,WPARAM w,LPARAM l){
 switch(message){case WM_SIZE:app.resize();return 0;case WM_CONTEXTMENU:case WM_NCRBUTTONUP:return 0;
 case WM_GETMINMAXINFO:{auto*p=reinterpret_cast<MINMAXINFO*>(l);p->ptMinTrackSize={380,500};return 0;}
 case WM_COPYDATA:{auto*c=reinterpret_cast<COPYDATASTRUCT*>(l);if(c&&c->dwData==115&&c->cbData>=2&&c->cbData<=2048&&c->cbData%2==0){auto*p=static_cast<const wchar_t*>(c->lpData);if(p[c->cbData/2-1]==0)app.openURI(std::wstring(p,c->cbData/2-1));}return TRUE;}
 case WM_TIMER:app.tick();return 0;
 case WM_PAINT:{PAINTSTRUCT ps;HDC dc=BeginPaint(hwnd,&ps);RECT r;GetClientRect(hwnd,&r);FillRect(dc,&r,reinterpret_cast<HBRUSH>(COLOR_WINDOW+1));SetBkMode(dc,TRANSPARENT);const wchar_t*text=app.startingRuntime?L"Preparing EpikBlox. Installing the page renderer…":L"Loading EpikBlox…";DrawTextW(dc,text,-1,&r,DT_CENTER|DT_VCENTER|DT_SINGLELINE);EndPaint(hwnd,&ps);return 0;}
 case WM_DESTROY:app.close();PostQuitMessage(0);return 0;
 }return DefWindowProcW(hwnd,message,w,l);
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int show){
 CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);SetProcessDPIAware();int argc=0;LPWSTR*argv=CommandLineToArgvW(GetCommandLineW(),&argc);std::wstring uri;
 for(int i=1;i<argc;i++){std::wstring a=argv[i];if(a==L"--engine"&&i+1<argc)app.engine=argv[++i];else if(a.rfind(L"epikblox://",0)==0||site(a))uri=a;}LocalFree(argv);
 if(auto previous=FindWindowW(L"EpikBloxNativeShell",nullptr)){COPYDATASTRUCT c={115,static_cast<DWORD>((uri.size()+1)*sizeof(wchar_t)),uri.data()};SendMessageTimeoutW(previous,WM_COPYDATA,0,reinterpret_cast<LPARAM>(&c),SMTO_ABORTIFHUNG,1500,nullptr);ShowWindow(previous,SW_RESTORE);SetForegroundWindow(previous);CoUninitialize();return 0;}
 wchar_t exe[32768];GetModuleFileNameW(nullptr,exe,32768);app.binaries=fs::path(exe).parent_path();
 PWSTR local=nullptr;SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local);app.data=fs::path(take(local))/L"EpikBloxNative"/L"UserData";
 try{fs::create_directories(app.data);}catch(...){MessageBoxW(nullptr,L"Could not open the EpikBlox data folder.",L"EpikBlox",MB_ICONERROR);return 1;}
 if(app.engine.filename()!=L"EpikbloxEngine.exe"||!fs::exists(app.engine)){MessageBoxW(nullptr,L"Launch EpikBlox from its installed shortcut. The game engine could not be found.",L"EpikBlox",MB_ICONERROR);return 1;}
 app.enabled=readJSON(app.data/L"preferences.json").value("discord",true);app.activity=app.data/(L"presence-"+std::to_wstring(GetCurrentProcessId())+L".json");app.pendingURI=uri;app.checkAt=GetTickCount64()+2000;
 WNDCLASSEXW wc={sizeof(wc)};wc.hInstance=instance;wc.lpfnWndProc=windowProc;wc.lpszClassName=L"EpikBloxNativeShell";wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));wc.hIconSm=wc.hIcon;wc.hbrBackground=reinterpret_cast<HBRUSH>(COLOR_WINDOW+1);RegisterClassExW(&wc);
 app.window=CreateWindowExW(0,wc.lpszClassName,L"EpikBlox",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,1280,840,nullptr,nullptr,instance,nullptr);if(!app.window)return 2;
 ShowWindow(app.window,show);UpdateWindow(app.window);SetTimer(app.window,1,100,nullptr);app.activityState("Browsing games");app.startPresence();app.initialize();
 MSG message;while(GetMessageW(&message,nullptr,0,0)>0){TranslateMessage(&message);DispatchMessageW(&message);}CoUninitialize();return 0;
}
