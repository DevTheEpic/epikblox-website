// A native host for the previous Player's bundled Chromium pages. Games run in the classic executable.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wincrypt.h>
#include <shellapi.h>
#include <commdlg.h>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <vector>
#include <string>
#include "json.hpp"
#include "../Client/win/ClassicPlayerWindow.h"
#include "../Client/win/ClassicWindow.h"
#include "../Client/win/ClassicProtocol.h"
using json=nlohmann::json;namespace fs=std::filesystem;
extern "C" {
int ep_site_studio_init(void*,const char*);
int ep_site_process();int ep_site_init(void*,const char*,const char*,const char*,const char*,const char*);
void ep_site_tick();void ep_site_probe_paint();int ep_site_state();void ep_site_show(int);int ep_site_pop(char*,int);
void ep_site_post(const char*);void ep_site_execute(const char*);void ep_site_close();void ep_site_retry();
void ep_discord_start_for_role(DWORD,BOOL);void ep_discord_stop();
}
namespace {
const char* origin="https://epikblox-website.onrender.com";
HWND window,parentWindow;bool joining=false,announced=false;fs::path binaries,root,profile;
bool fullscreen=false,playing=false,closing=false;WINDOWPLACEMENT placement={sizeof(placement)};
HANDLE helper=nullptr,output=nullptr,job=nullptr;
std::string inputBuffer,pendingURL,lastURL,checkedURL;bool bridgeReady=false;
HWND gameList,actionPlay,actionLocal,actionRetry,feedback;bool fallback=false,manualFallback=false,painted=false;ULONGLONG startedAt;
void setFallback(bool value,bool manual);
bool tell(UINT command,const std::wstring& text=L""){
    if(!parentWindow||!IsWindow(parentWindow))return false;
    COPYDATASTRUCT packet={command,(DWORD)((text.size()+1)*sizeof(wchar_t)),(void*)text.c_str()};DWORD_PTR result=0;
    return SendMessageTimeoutW(parentWindow,WM_COPYDATA,(WPARAM)window,(LPARAM)&packet,SMTO_ABORTIFHUNG,3000,&result)&&result;
}
std::wstring wide(const std::string& text){if(text.empty())return {};int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,text.data(),(int)text.size(),nullptr,0);
    if(n<=0)throw std::runtime_error("Invalid game text.");std::wstring s(n,0);MultiByteToWideChar(CP_UTF8,0,text.data(),(int)text.size(),s.data(),n);return s;}
void showLobby(){if(parentWindow&&!announced&&!playing&&!joining){announced=tell(PlayerWindow::Lobby);}}

std::string read(const fs::path& p){std::ifstream f(p,std::ios::binary);return std::string(std::istreambuf_iterator<char>(f),{});}
std::string utf(const std::wstring& v){int n=WideCharToMultiByte(CP_UTF8,0,v.c_str(),(int)v.size(),nullptr,0,nullptr,nullptr);std::string s(n,0);if(n)WideCharToMultiByte(CP_UTF8,0,v.c_str(),(int)v.size(),s.data(),n,nullptr,nullptr);return s;}
void send(const json& data){ep_site_post(data.dump().c_str());}
void secureErase(std::string& s){if(!s.empty())SecureZeroMemory(s.data(),s.size());s.clear();}
std::string restore(){
    auto encrypted=read(profile/L"native-session.bin");if(encrypted.empty()||encrypted.size()>8192)return {};
    DATA_BLOB in={(DWORD)encrypted.size(),(BYTE*)encrypted.data()},out={};if(!CryptUnprotectData(&in,nullptr,nullptr,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&out))return {};
    std::string cookie;if(out.cbData<=4096)cookie.assign((char*)out.pbData,out.cbData);SecureZeroMemory(out.pbData,out.cbData);LocalFree(out.pbData);return cookie;
}
void remember(const std::string& s){
    if(s.empty()||s.size()>4096)return;
    DATA_BLOB in={(DWORD)s.size(),(BYTE*)s.data()},out={};if(!CryptProtectData(&in,L"Epikblox session",nullptr,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&out))return;
    auto tmp=profile/L"native-session.tmp";std::ofstream f(tmp,std::ios::binary);f.write((char*)out.pbData,out.cbData);f.close();if(f)MoveFileExW(tmp.c_str(),(profile/L"native-session.bin").c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH);
    LocalFree(out.pbData);
}
void setFullscreen(bool on){if(on==fullscreen)return;
    if(parentWindow){tell(PlayerWindow::Fullscreen,on?L"1":L"0");fullscreen=on;send({{"kind","fullscreen"},{"fullscreen",on}});return;}
    if(on){GetWindowPlacement(window,&placement);MONITORINFO m={sizeof(m)};GetMonitorInfoW(MonitorFromWindow(window,MONITOR_DEFAULTTONEAREST),&m);
        SetWindowLongW(window,GWL_STYLE,WS_POPUP|WS_VISIBLE|WS_CLIPCHILDREN);SetWindowPos(window,nullptr,m.rcMonitor.left,m.rcMonitor.top,m.rcMonitor.right-m.rcMonitor.left,m.rcMonitor.bottom-m.rcMonitor.top,SWP_FRAMECHANGED|SWP_NOZORDER);}
    else{SetWindowLongW(window,GWL_STYLE,WS_OVERLAPPEDWINDOW|WS_VISIBLE|WS_CLIPCHILDREN);SetWindowPlacement(window,&placement);SetWindowPos(window,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOSIZE|SWP_NOMOVE|SWP_NOZORDER);}
    fullscreen=on;send({{"kind","fullscreen"},{"fullscreen",on}});
}
void lobby(bool game){playing=game;if(!game && ep_site_state()<0)setFallback(true,false);ep_site_show(!game&&!fallback);if(!parentWindow){ShowWindow(window,game?SW_HIDE:SW_SHOW);if(!game)SetForegroundWindow(window);}send({{"kind","game"},{"active",game}});}
void closeHandles(){if(helper)CloseHandle(helper);if(output)CloseHandle(output);if(job)CloseHandle(job);helper=output=job=nullptr;inputBuffer.clear();}
void startHelper(const json& message){
    if(helper)throw std::runtime_error("A game is already opening.");
    SECURITY_ATTRIBUTES sa={sizeof(sa),nullptr,TRUE};HANDLE inRead=nullptr,inWrite=nullptr,outWrite=nullptr;
    if(!CreatePipe(&inRead,&inWrite,&sa,32768))throw std::runtime_error("Could not connect to the game engine.");
    if(!CreatePipe(&output,&outWrite,&sa,32768)){CloseHandle(inRead);CloseHandle(inWrite);throw std::runtime_error("Could not connect to the game engine.");}
    SetHandleInformation(inWrite,HANDLE_FLAG_INHERIT,0);SetHandleInformation(output,HANDLE_FLAG_INHERIT,0);
    STARTUPINFOW si={sizeof(si)};si.dwFlags=STARTF_USESTDHANDLES|STARTF_USESHOWWINDOW;si.wShowWindow=SW_HIDE;si.hStdInput=inRead;si.hStdOutput=outWrite;si.hStdError=outWrite;PROCESS_INFORMATION pi={};
    auto exe=root/L"EpikbloxAvatar.exe";auto cmd=L"\""+exe.wstring()+L"\" --classic-join";
    bool ok=CreateProcessW(exe.c_str(),cmd.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|CREATE_SUSPENDED,nullptr,root.c_str(),&si,&pi)!=FALSE;
    CloseHandle(inRead);CloseHandle(outWrite);
    if(ok){job=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION info={};info.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if(job&&SetInformationJobObject(job,JobObjectExtendedLimitInformation,&info,sizeof(info)))AssignProcessToJobObject(job,pi.hProcess);
        helper=pi.hProcess;ResumeThread(pi.hThread);CloseHandle(pi.hThread);}
    json instruction=message;if(parentWindow)instruction["embedded"]=true;
    std::string body=instruction.dump()+"\n";DWORD wrote=0;if(ok)ok=WriteFile(inWrite,body.data(),(DWORD)body.size(),&wrote,nullptr)&&wrote==body.size();
    secureErase(body);CloseHandle(inWrite);if(!ok){closeHandles();throw std::runtime_error("The game helper could not start.");}
    if(parentWindow && message.contains("url")){joining=true;tell(PlayerWindow::Loading,L"Joining game");}
}
void dispatchLaunch(){
    if(pendingURL.empty() || joining || playing || helper)return;
    std::string cookie;
    if(checkedURL!=pendingURL){checkedURL=pendingURL;cookie=restore();}
    if(!cookie.empty()){
        auto url=pendingURL;pendingURL.clear();checkedURL.clear();lastURL=url;
        try{startHelper({{"url",url},{"cookie",cookie}});}
        catch(const std::exception& error){if(parentWindow)tell(PlayerWindow::Error,wide(error.what()));}
        secureErase(cookie);return;
    }
    if(bridgeReady){
        auto js="window.epikNativePlayer.launch("+json(pendingURL).dump()+");";
        ep_site_execute(js.c_str());pendingURL.clear();checkedURL.clear();
    }
}
void pollHelper(){
    if(!helper)return;char buf[4096];DWORD ready=0,n=0;
    while(PeekNamedPipe(output,nullptr,0,nullptr,&ready,nullptr)&&ready && ReadFile(output,buf,std::min<DWORD>(sizeof(buf),ready),&n,nullptr)){inputBuffer.append(buf,n);if(inputBuffer.size()>65536){closeHandles();return;}}
    size_t e;while((e=inputBuffer.find('\n'))!=std::string::npos){auto line=inputBuffer.substr(0,e);inputBuffer.erase(0,e+1);auto event=json::parse(line,nullptr,false);if(!event.is_object())continue;
        auto what=event.value("event",std::string());
        if(parentWindow&&what=="loading")tell(PlayerWindow::Loading,wide(event.value("message",std::string("Joining game"))));
        else if(parentWindow&&what=="open"){
            auto path=wide(event.at("place").get<std::string>()),user=wide(event.at("user").get<std::string>()),key=wide(event.at("key").get<std::string>());
            tell(PlayerWindow::Online,path+L"\n"+user+L"\n"+std::to_wstring(event.at("port").get<int>())+L"\n"+key);
        }else if(parentWindow&&what=="terrain"){tell(PlayerWindow::Terrain,L"terrain");}
        else if(what=="ready"){joining=false;lobby(true);}
        else if(what=="error"){auto message=event.value("message",std::string("Could not join this game."));if(parentWindow)tell(PlayerWindow::Error,wide(message));send({{"kind","error"},{"message",message}});}}
    if(WaitForSingleObject(helper,0)==WAIT_OBJECT_0){DWORD status=1;GetExitCodeProcess(helper,&status);closeHandles();if(status==86){if(!parentWindow)PostMessageW(window,WM_CLOSE,0,0);return;}if(parentWindow&&(playing||joining))tell(PlayerWindow::Return);joining=false;lobby(false);}
}
void pickLocal(){wchar_t path[32768]={};OPENFILENAMEW d={sizeof(d)};d.hwndOwner=window;d.lpstrFilter=L"Epikblox games\0*.epik;*.rbxl;*.rblx\0\0";d.lpstrFile=path;d.nMaxFile=32768;d.Flags=OFN_FILEMUSTEXIST|OFN_NOCHANGEDIR;
    if(GetOpenFileNameW(&d)){if(parentWindow){tell(PlayerWindow::Local,path);return;}auto exe=root/L"EPIKBLOX Player.exe";std::wstring cmd=L"\""+exe.wstring()+L"\" \""+path+L"\"";STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={};if(CreateProcessW(exe.c_str(),cmd.data(),nullptr,nullptr,FALSE,0,nullptr,root.c_str(),&si,&pi)){CloseHandle(pi.hThread);CloseHandle(pi.hProcess);}}}
void request(json& event){
    auto m=event.value("message",json::object());auto a=m.value("action",std::string());auto id=m.value("id",int64_t(0));std::string cookie=event.value("cookie",std::string());json v=json::object();
    try{
        if(a=="interface-ready"){bridgeReady=true;v={{"ready",true}};}
        else if(a=="session"){if(m.value("loggedIn",false)&&!cookie.empty())remember(cookie);else fs::remove(profile/L"native-session.bin");v={{"saved",true}};}
        else if(a=="play"){if(cookie.empty())throw std::runtime_error("Sign in to join a game.");lastURL=m.value("url",std::string());startHelper({{"url",lastURL},{"cookie",cookie}});v={{"started",true}};}
        else if(a=="logout"){if(!cookie.empty()&&!helper)startHelper({{"logout",true},{"cookie",cookie}});fs::remove(profile/L"native-session.bin");v={{"signedOut",true}};}
        else if(a=="fullscreen-state")v={{"fullscreen",fullscreen}};
        else if(a=="fullscreen"||a=="fullscreen-set"){setFullscreen(m.value("fullscreen",!fullscreen));v={{"fullscreen",fullscreen}};}
        else throw std::runtime_error("Unsupported Player action.");
        if(id)send({{"kind","response"},{"id",id},{"ok",true},{"value",v}});
    }catch(const std::exception& e){if(id)send({{"kind","response"},{"id",id},{"ok",false},{"error",e.what()}});else send({{"kind","error"},{"message",e.what()}});}
    secureErase(cookie);
}
const wchar_t* titles[]={L"Crossroads",L"DoomSpire and Towers",L"Fencing",L"Midnight Sword Fight",L"Be Crushed by a Speeding Wall!",L"OH NOES! The moon is falling!",L"Terrain Test",L"Teapots of Doom"};
const char* games[]={"test","doomspire","fencing","midnight-sword-fight","speeding-wall","moon-falling","terrian-test","teapots-of-doom"};
void layoutFallback(){
    if(!gameList)return;RECT r;GetClientRect(window,&r);int width=std::min(650L,std::max(270L,r.right-36)),x=(r.right-width)/2,y=std::max(12L,(r.bottom-330)/2);
    MoveWindow(feedback,x,y,width,30,TRUE);MoveWindow(gameList,x,y+32,width,218,TRUE);
    int each=(width-16)/3;MoveWindow(actionPlay,x,y+262,each,36,TRUE);MoveWindow(actionLocal,x+each+8,y+262,each,36,TRUE);MoveWindow(actionRetry,x+2*(each+8),y+262,each,36,TRUE);
}
void setFallback(bool value,bool manual){
    fallback=value;manualFallback=manual;
    if(!gameList && value){
        auto control=[](LPCWSTR type,LPCWSTR label,DWORD style,int id){HWND h=CreateWindowExW(0,type,label,WS_CHILD|style,0,0,0,0,window,(HMENU)(INT_PTR)id,GetModuleHandleW(nullptr),nullptr);SendMessageW(h,WM_SETFONT,(WPARAM)GetStockObject(DEFAULT_GUI_FONT),TRUE);return h;};
        feedback=control(L"STATIC",L"Games",SS_LEFT,0);gameList=control(L"LISTBOX",L"",LBS_NOTIFY|WS_BORDER|WS_VSCROLL|WS_TABSTOP,41);
        for(auto name:titles)SendMessageW(gameList,LB_ADDSTRING,0,(LPARAM)name);SendMessageW(gameList,LB_SETCURSEL,0,0);
        actionPlay=control(L"BUTTON",L"Play",WS_TABSTOP|BS_DEFPUSHBUTTON,42);actionLocal=control(L"BUTTON",L"Open local game",WS_TABSTOP,40);actionRetry=control(L"BUTTON",L"Open website",WS_TABSTOP,43);
    }
    ep_site_show(!value&&!playing);for(auto h:{gameList,feedback,actionPlay,actionLocal,actionRetry})if(h)ShowWindow(h,value?SW_SHOW:SW_HIDE);
    if(value){layoutFallback();showLobby();SetFocus(gameList);}
}
void selectedGame(){
    int i=(int)SendMessageW(gameList,LB_GETCURSEL,0,0);if(i<0||i>=8||helper)return;auto cookie=restore();
    if(cookie.empty()){if(parentWindow)tell(PlayerWindow::Notice,L"Sign in on the website to join an online game.");
        else if(feedback)SetWindowTextW(feedback,L"Sign in on the website to join an online game.");setFallback(false,false);ep_site_retry();return;}
    try{startHelper({{"url",std::string("https://epikblox-website.justusguy421.workers.dev/play/")+games[i]+"/"},{"cookie",cookie}});}
    catch(const std::exception& e){if(parentWindow)tell(PlayerWindow::Error,wide(e.what()));else if(feedback)SetWindowTextW(feedback,wide(e.what()).c_str());}secureErase(cookie);
}
LRESULT CALLBACK proc(HWND h,UINT m,WPARAM w,LPARAM l){
    if(m==PlayerWindow::Back){joining=false;lobby(false);if(parentWindow)ep_site_show(!fallback);return 0;}
    if(m==WM_COPYDATA && (HWND)w==parentWindow && l){
        auto data=(COPYDATASTRUCT*)l;
        if(data->dwData!=ClassicProtocol::message || !data->lpData || data->cbData<2 || data->cbData>3602 || data->cbData%2)return 0;
        auto raw=(const wchar_t*)data->lpData;size_t count=data->cbData/sizeof(wchar_t);
        if(raw[count-1] || wcslen(raw)!=count-1 || !ClassicProtocol::valid(raw))return 0;
        pendingURL=utf(raw);return 1;
    }
    if(m==PlayerWindow::Retry){if(!lastURL.empty())pendingURL=lastURL;return 0;}
    if(m==WM_CLOSE){closing=true;return 0;}
    if(m==WM_SIZE&&fallback)layoutFallback();
    if(m==WM_COMMAND&&(LOWORD(w)==42||(LOWORD(w)==41&&HIWORD(w)==LBN_DBLCLK))){selectedGame();return 0;}
    if(m==WM_COMMAND&&LOWORD(w)==43){setFallback(false,false);painted=false;startedAt=GetTickCount64();ep_site_retry();return 0;}
    if(m==WM_KEYDOWN){if(w==VK_F11){setFullscreen(!fullscreen);return 0;}if(w==VK_F7){setFallback(!fallback,true);return 0;}}
    if(m==WM_COMMAND && LOWORD(w)==40){pickLocal();return 0;}
    return DefWindowProcW(h,m,w,l);
}
}
static int showStudioSite(HINSTANCE instance,HWND parent,const fs::path& local){
    WNDCLASSW cls={};cls.lpfnWndProc=DefWindowProcW;cls.hInstance=instance;cls.lpszClassName=L"EpikbloxStudioWebsite";cls.hCursor=LoadCursorW(nullptr,IDC_ARROW);
    RegisterClassW(&cls);
    RECT r={};GetClientRect(parent,&r);
    HWND child=CreateWindowExW(0,cls.lpszClassName,L"Epikblox website",WS_CHILD|WS_CLIPCHILDREN|WS_VISIBLE,0,0,r.right,r.bottom,parent,nullptr,instance,nullptr);
    if(!child)return 2;
    fs::path dir=local/L"Epikblox"/L"StudioWebsite";HANDLE use=CreateMutexW(nullptr,FALSE,L"Local\\EpikbloxStudioWebsiteProfile");
    bool separate=use && GetLastError()==ERROR_ALREADY_EXISTS;
    if(separate)dir/=std::to_wstring(GetCurrentProcessId());
    const int ok=ep_site_studio_init(child,utf(dir.wstring()).c_str());if(ok!=1){if(use)CloseHandle(use);return 3;}
    HWND retry=nullptr;bool quit=false;
    while(IsWindow(parent)&&IsWindow(child)&&!quit){
        MSG m;while(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){
            if(m.message==WM_QUIT || (m.message==WM_CLOSE && m.hwnd==child)){quit=true;break;}
            if(m.hwnd==child && m.message==WM_COMMAND && LOWORD(m.wParam)==1){ep_site_retry();if(retry){DestroyWindow(retry);retry=nullptr;}continue;}
            TranslateMessage(&m);DispatchMessageW(&m);
        }
        if(quit)break;RECT area;GetClientRect(parent,&area);
        if(area.right!=r.right || area.bottom!=r.bottom){r=area;MoveWindow(child,0,0,r.right,r.bottom,TRUE);}
        ep_site_tick();
        if(ep_site_state()<0 && !retry)retry=CreateWindowW(L"BUTTON",L"Website unavailable. Retry",WS_CHILD|WS_VISIBLE|WS_TABSTOP,20,20,210,34,child,(HMENU)1,instance,nullptr);
        char data[4096];while(ep_site_pop(data,sizeof(data))>0){}
        MsgWaitForMultipleObjects(0,nullptr,FALSE,16,QS_ALLINPUT);
    }
    ep_site_close();if(IsWindow(child))DestroyWindow(child);if(use)CloseHandle(use);
    return 0;
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int show){
    ClassicWindow::enableDpi();int child=ep_site_process();if(child>=0)return child;
    try{
        wchar_t me[32768],local[32768];GetModuleFileNameW(nullptr,me,32768);binaries=fs::path(me).parent_path();root=binaries.parent_path();
        GetEnvironmentVariableW(L"LOCALAPPDATA",local,32768);
        int count=0;LPWSTR* start=CommandLineToArgvW(GetCommandLineW(),&count);
        HWND studio=nullptr;
        if(start && count==2 && wcsncmp(start[1],L"--studio-start=",15)==0)studio=(HWND)(UINT_PTR)_wcstoui64(start[1]+15,nullptr,10);
        if(start)LocalFree(start);
        if(studio)return IsWindow(studio)?showStudioSite(instance,studio,local):2;
        profile=fs::path(local)/L"Epikblox"/L"Player";
        auto updater=LoadLibraryW((binaries/L"EpikbloxUpdater.dll").c_str());if(updater){using Check=void(__cdecl*)(const wchar_t*);auto check=(Check)GetProcAddress(updater,"EpikbloxCheckUpdates");if(check)check(root.c_str());}
        fs::create_directories(profile);if(!fs::exists(profile/L"migrated")){for(auto p:{root/L"UserData"/L"Profile"/L"native-session.bin",fs::path(local)/L"EpikBloxClient"/L"UserData"/L"native-session.bin"})if(fs::is_regular_file(p)&&!fs::exists(profile/L"native-session.bin")){fs::copy_file(p,profile/L"native-session.bin");break;}std::ofstream(profile/L"migrated").put('1');}
        int argc=0;auto argv=CommandLineToArgvW(GetCommandLineW(),&argc);if(argv){for(int i=1;i<argc;++i){std::wstring a=argv[i];if(a.rfind(L"--epik-host=",0)==0)parentWindow=(HWND)(UINT_PTR)_wcstoui64(a.c_str()+12,nullptr,10);else if(a.find(L"epikblox://")==0||a.find(L"https://epikblox-website.")==0)pendingURL=utf(a);}LocalFree(argv);}
        WNDCLASSW wc={};wc.lpfnWndProc=proc;wc.hInstance=instance;wc.lpszClassName=L"EpikbloxClassicShell";wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(128));wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);RegisterClassW(&wc);
        if(parentWindow&&!IsWindow(parentWindow))return 1;
        window=CreateWindowExW(0,wc.lpszClassName,L"EPIKBLOX Player", (parentWindow?WS_CHILD:WS_OVERLAPPEDWINDOW)|WS_CLIPCHILDREN,parentWindow?0:CW_USEDEFAULT,parentWindow?0:CW_USEDEFAULT,1180,760,parentWindow,nullptr,instance,nullptr);if(!window)return 1;
        if(!parentWindow)ClassicWindow::show(window,show);std::string cookie=restore(),script=read(binaries/L"player-bridge.js");if(script.empty())throw std::runtime_error("The Player interface is missing.");
        int ok=ep_site_init(window,utf(profile.wstring()).c_str(),origin,"EpikbloxApp/Desktop/1.290.11430 EpikbloxClassic/0.5.2",script.c_str(),cookie.c_str());secureErase(cookie);if(ok==2)return 0;if(ok!=1)throw std::runtime_error("The Player interface could not open.");
        if(!parentWindow)ep_discord_start_for_role(GetCurrentProcessId(),FALSE);startedAt=GetTickCount64();
        while(!closing && (!parentWindow || IsWindow(parentWindow))){MSG m;while(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){if(m.message==WM_QUIT){closing=true;break;}TranslateMessage(&m);DispatchMessageW(&m);}if(closing)break;
            ep_site_tick();ep_site_probe_paint();if(parentWindow && !announced && !playing && !joining && ep_site_state()==1)showLobby();char buffer[32768];int n;
            while((n=ep_site_pop(buffer,sizeof(buffer)))>0){auto event=json::parse(buffer,buffer+n,nullptr,false);SecureZeroMemory(buffer,n);if(!event.is_object())continue;auto kind=event.value("kind",std::string());
                if(kind=="request")request(event);else if(kind=="native-lobby")setFallback(!fallback,true);else if(kind=="lobby-painted"){painted=true;showLobby();if(fallback&&!manualFallback)setFallback(false,false);}else if(kind=="error"){bridgeReady=false;painted=false;if(!playing){setFallback(true,false);SetWindowTextW(feedback,wide(event.value("message",std::string("The website could not load."))).c_str());}}else if(kind=="loaded")ClassicWindow::timing("website-loaded");}
            if(!painted&&!fallback&&!playing&&GetTickCount64()-startedAt>12000)setFallback(true,false);
            pollHelper();dispatchLaunch();MsgWaitForMultipleObjects(0,nullptr,FALSE,15,QS_ALLINPUT);}
        closeHandles();ep_discord_stop();ep_site_close();DestroyWindow(window);return 0;
    }catch(const std::exception& e){if(parentWindow && window)tell(PlayerWindow::Error,wide(e.what()));else MessageBoxW(NULL,L"The Player home page could not start.",L"EPIKBLOX Player",MB_ICONERROR);return 1;}
}
