#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <wrl.h>
#include <wrl/event.h>
#include <chrono>
#include <cstring>
#include <deque>
#include <filesystem>
#include <string>
#include "../../native-desktop/vendor/WebView2.h"
#include "../../native-desktop/vendor/json.hpp"

using Microsoft::WRL::ComPtr;
using Microsoft::WRL::Callback;
using json = nlohmann::json;
namespace fs = std::filesystem;
static std::wstring wide(const std::string &s) {
    int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),(int)s.size(),nullptr,0);
    if(!n)return {};std::wstring out(n,0);MultiByteToWideChar(CP_UTF8,0,s.data(),(int)s.size(),out.data(),n);return out;
}
static std::string utf8(const std::wstring &s) {
    int n=WideCharToMultiByte(CP_UTF8,0,s.data(),(int)s.size(),nullptr,0,nullptr,nullptr);
    if(!n)return {};std::string out(n,0);WideCharToMultiByte(CP_UTF8,0,s.data(),(int)s.size(),out.data(),n,nullptr,nullptr);return out;
}
static std::wstring take(LPWSTR s){std::wstring out=s?s:L"";CoTaskMemFree(s);return out;}

struct Website {
    HWND window=nullptr;HMODULE loader=nullptr;HANDLE installer=nullptr;
    ComPtr<ICoreWebView2Environment> environment;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;
    ComPtr<ICoreWebView2CookieManager> cookies;
    std::deque<std::string> events;
    std::wstring origin,domain,agent,script,initialCookie;
    fs::path data,binaries;
    RECT bounds{};
    int state=0;unsigned int generation=0;bool alive=false,visible=true,installed=false,com=false,loggingOut=false;
    bool own(const std::wstring &s)const{return s==origin||s.rfind(origin+L"/",0)==0;}
    bool game(const std::wstring &s)const{
        if(s.rfind(L"epikblox://",0)==0)return true;
        if(!own(s))return false;
        auto p=s.substr(origin.size());
        return p.rfind(L"/play/",0)==0||p.rfind(L"/new/play/",0)==0||
            ((p.rfind(L"/build?",0)==0||p.rfind(L"/new/build?",0)==0)&&p.find(L"game=")!=std::wstring::npos);
    }
    void event(const json &j){if(alive&&events.size()<64)events.push_back(j.dump());}
    void error(const char *message){state=-1;if(controller)controller->put_IsVisible(FALSE);event({{"kind","error"},{"message",message}});}
    void clearSaved(){DeleteFileW((data/L"native-session.bin").c_str());}
    void clearCookie(){if(cookies)cookies->DeleteCookiesWithDomainAndPath(domain==L"127.0.0.1"||domain==L"localhost"?L"fixture":L"__Host-epikblox_session",domain.c_str(),L"/");clearSaved();}
    void session(json message){
        if(!cookies){event({{"kind","request"},{"message",message},{"cookie",""}});return;}
        auto page=generation;
        cookies->GetCookies(origin.c_str(),Callback<ICoreWebView2GetCookiesCompletedHandler>([this,message,page](HRESULT h,ICoreWebView2CookieList *list)->HRESULT{
            if(!alive||(page!=generation&&message.value("action",std::string())!="logout")||(loggingOut&&message.value("action",std::string())=="session"))return S_OK;std::string header;
            if(SUCCEEDED(h)&&list){UINT count=0;list->get_Count(&count);for(UINT i=0;i<count;i++){
                ComPtr<ICoreWebView2Cookie> cookie;list->GetValueAtIndex(i,&cookie);LPWSTR raw=nullptr;cookie->get_Name(&raw);auto name=take(raw);
                if(name!=L"__Host-epikblox_session"&&!(origin.rfind(L"http://",0)==0&&name==L"fixture"))continue;
                cookie->get_Value(&raw);auto value=take(raw);if(value.size()>2048)continue;header=utf8(name+L"="+value);break;
            }}
            if(message.value("action",std::string())=="logout")clearCookie();
            event({{"kind","request"},{"message",message},{"cookie",header}});return S_OK;
        }).Get());
    }
    void installCookie(){
        if(initialCookie.empty()||!cookies)return;
        std::wstring prefix=origin.rfind(L"http://",0)==0?L"fixture=":L"__Host-epikblox_session=";
        auto start=initialCookie.find(prefix);if(start==std::wstring::npos)return;
        auto value=initialCookie.substr(start+prefix.size());auto end=value.find(L';');if(end!=std::wstring::npos)value.resize(end);
        ComPtr<ICoreWebView2Cookie> cookie;if(SUCCEEDED(cookies->CreateCookie(prefix.substr(0,prefix.size()-1).c_str(),value.c_str(),domain.c_str(),L"/",&cookie))){
            cookie->put_IsHttpOnly(TRUE);cookie->put_IsSecure(origin.rfind(L"https://",0)==0);
            cookie->put_SameSite(COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX);
            cookie->put_Expires((double)std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count()+400.*86400.);
            cookies->AddOrUpdateCookie(cookie.Get());
        }
        SecureZeroMemory(initialCookie.data(),initialCookie.size()*sizeof(wchar_t));initialCookie.clear();
    }
    void resize(){if(!controller)return;RECT next;GetClientRect(window,&next);if(!EqualRect(&next,&bounds)){bounds=next;controller->put_Bounds(bounds);}}
    void show(bool show){
        if(visible==show)return;visible=show;if(!controller)return;
        ComPtr<ICoreWebView2_3> extended;view.As(&extended);
        if(show){if(extended)extended->Resume();if(state==1){controller->put_IsVisible(TRUE);if(GetForegroundWindow()==window)controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);}}
        else{controller->put_IsVisible(FALSE);if(extended)extended->TrySuspend(Callback<ICoreWebView2TrySuspendCompletedHandler>([](HRESULT,BOOL)->HRESULT{return S_OK;}).Get());if(GetForegroundWindow()==window)SetFocus(window);}
    }
    void failure(HRESULT h){
        if(!alive)return;
        if(!installed&&(h==HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)||h==HRESULT_FROM_WIN32(ERROR_PRODUCT_UNINSTALLED))&&fs::exists(binaries/L"MicrosoftEdgeWebview2Setup.exe")){
            installed=true;SHELLEXECUTEINFOW execute{sizeof(execute)};execute.fMask=SEE_MASK_NOCLOSEPROCESS;execute.hwnd=window;execute.lpVerb=L"open";
            auto setup=binaries/L"MicrosoftEdgeWebview2Setup.exe";execute.lpFile=setup.c_str();execute.lpParameters=L"/silent /install";execute.nShow=SW_HIDE;
            if(ShellExecuteExW(&execute)&&execute.hProcess){installer=execute.hProcess;event({{"kind","installing"}});return;}
        }
        error("The website renderer could not start. Reconnect and press Retry to install or start Microsoft WebView2.");
    }
    void configure(){
        ComPtr<ICoreWebView2Settings> settings;view->get_Settings(&settings);
        settings->put_AreDefaultContextMenusEnabled(FALSE);settings->put_IsStatusBarEnabled(FALSE);settings->put_AreHostObjectsAllowed(FALSE);
        ComPtr<ICoreWebView2Settings4> privacy;settings.As(&privacy);if(privacy){privacy->put_IsPasswordAutosaveEnabled(FALSE);privacy->put_IsGeneralAutofillEnabled(FALSE);}
        ComPtr<ICoreWebView2Settings2> settings2;settings.As(&settings2);if(settings2){LPWSTR raw=nullptr;settings2->get_UserAgent(&raw);settings2->put_UserAgent((take(raw)+L" "+agent).c_str());}
        ComPtr<ICoreWebView2_2> version2;view.As(&version2);if(!version2||FAILED(version2->get_CookieManager(&cookies))){error("The website renderer needs an update.");return;}
        installCookie();EventRegistrationToken token;
        view->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>([this](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs *args)->HRESULT{
            LPWSTR raw=nullptr;args->get_Uri(&raw);auto url=take(raw);
            if(game(url)){args->put_Cancel(TRUE);session({{"action","play"},{"url",utf8(url)}});return S_OK;}
            if(own(url)&&url.find(L"/api/account/discord/browser")!=std::wstring::npos){args->put_Cancel(TRUE);ShellExecuteW(window,L"open",(origin+L"/account?discord=browser#discord-settings").c_str(),nullptr,nullptr,SW_SHOWNORMAL);return S_OK;}
            if(!own(url)){args->put_Cancel(TRUE);if(url.rfind(L"https://",0)==0||url.rfind(L"http://",0)==0)ShellExecuteW(window,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL);}
            else {generation++;loggingOut=false;}
            return S_OK;
        }).Get(),&token);
        view->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>([this](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs *args)->HRESULT{
            args->put_Handled(TRUE);LPWSTR raw=nullptr;args->get_Uri(&raw);auto url=take(raw);
            if(game(url))session({{"action","play"},{"url",utf8(url)}});
            else if(own(url))view->Navigate(url.c_str());else if(url.rfind(L"https://",0)==0||url.rfind(L"http://",0)==0)ShellExecuteW(window,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL);
            return S_OK;
        }).Get(),&token);
        view->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>([this](ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs *args)->HRESULT{
            if(!alive)return S_OK;LPWSTR raw=nullptr;args->get_Source(&raw);auto source=take(raw);if(!own(source))return S_OK;view->get_Source(&raw);if(source!=take(raw))return S_OK;
            args->get_WebMessageAsJson(&raw);auto value=take(raw);if(value.size()>16384)return S_OK;
            try{auto m=json::parse(utf8(value));if(!m.is_object())return S_OK;auto action=m.value("action",std::string());
                if(action=="logout"){loggingOut=true;clearSaved();}
                if(action=="play"||action=="session"||action=="logout")session(m);else event({{"kind","request"},{"message",m}});
            }catch(...){}return S_OK;
        }).Get(),&token);
        view->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>([this](ICoreWebView2*,ICoreWebView2NavigationCompletedEventArgs *args)->HRESULT{
            if(!alive)return S_OK;BOOL ok=FALSE;args->get_IsSuccess(&ok);if(!ok){COREWEBVIEW2_WEB_ERROR_STATUS status;args->get_WebErrorStatus(&status);if(status!=COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED)error("Could not load EpikBlox. Check your connection and press Retry.");return S_OK;}
            state=1;if(visible)controller->put_IsVisible(TRUE);event({{"kind","loaded"}});return S_OK;
        }).Get(),&token);
        controller->add_AcceleratorKeyPressed(Callback<ICoreWebView2AcceleratorKeyPressedEventHandler>([this](ICoreWebView2Controller*,ICoreWebView2AcceleratorKeyPressedEventArgs *args)->HRESULT{
            UINT key=0;args->get_VirtualKey(&key);if(key!=VK_F11||(GetKeyState(VK_CONTROL)&0x8000)||(GetKeyState(VK_MENU)&0x8000)||(GetKeyState(VK_SHIFT)&0x8000))return S_OK;
            args->put_Handled(TRUE);COREWEBVIEW2_KEY_EVENT_KIND kind;args->get_KeyEventKind(&kind);COREWEBVIEW2_PHYSICAL_KEY_STATUS status{};args->get_PhysicalKeyStatus(&status);
            if((kind==COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN||kind==COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN)&&!status.WasKeyDown)event({{"kind","request"},{"message",{{"action","fullscreen"}}}});return S_OK;
        }).Get(),&token);
        resize();controller->put_IsVisible(visible);
        view->AddScriptToExecuteOnDocumentCreated(script.c_str(),Callback<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler>([this](HRESULT h,LPCWSTR)->HRESULT{
            if(!alive)return S_OK;if(FAILED(h)){failure(h);return S_OK;}view->Navigate((origin+L"/home").c_str());return S_OK;
        }).Get());
    }
    void create(){
        if(!alive)return;state=0;
        using Create=HRESULT(STDAPICALLTYPE*)(PCWSTR,PCWSTR,ICoreWebView2EnvironmentOptions*,ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);
        if(!loader)loader=LoadLibraryExW((binaries/L"WebView2Loader.dll").c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
        auto create=loader?reinterpret_cast<Create>(GetProcAddress(loader,"CreateCoreWebView2EnvironmentWithOptions")):nullptr;if(!create){failure(E_FAIL);return;}
        auto profile=data/L"Website";fs::create_directories(profile);
        auto result=create(nullptr,profile.c_str(),nullptr,Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([this](HRESULT h,ICoreWebView2Environment *env)->HRESULT{
            if(!alive)return S_OK;if(FAILED(h)||!env){failure(h);return S_OK;}environment=env;
            env->CreateCoreWebView2Controller(window,Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>([this](HRESULT h,ICoreWebView2Controller *control)->HRESULT{
                if(!alive)return S_OK;if(FAILED(h)||!control){failure(h);return S_OK;}controller=control;controller->get_CoreWebView2(&view);configure();return S_OK;
            }).Get());return S_OK;
        }).Get());if(FAILED(result))failure(result);
    }
} website;

extern "C" int ep_site_init(void *window,const char *folder,const char *origin,const char *agent,const char *script,const char *cookie){
    website.window=(HWND)window;website.data=wide(folder);website.origin=wide(origin);website.agent=wide(agent);website.script=wide(script);website.initialCookie=wide(cookie);
    auto start=website.origin.find(L"://");auto host=website.origin.substr(start+3);auto port=host.find(L':');website.domain=host.substr(0,port);
    wchar_t path[32768];GetModuleFileNameW(nullptr,path,32768);website.binaries=fs::path(path).parent_path();
    auto hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);website.com=SUCCEEDED(hr);website.alive=true;
    SetWindowLongPtrW(website.window,GWL_STYLE,GetWindowLongPtrW(website.window,GWL_STYLE)|WS_CLIPCHILDREN);
    if(FAILED(hr)){website.error("The website renderer could not initialize its UI thread.");return 0;}
    try{website.create();}catch(...){website.error("The website renderer could not create its profile folder.");}return 1;
}
extern "C" void ep_site_tick(){
    website.resize();if(website.installer&&WaitForSingleObject(website.installer,0)==WAIT_OBJECT_0){DWORD code=1;GetExitCodeProcess(website.installer,&code);CloseHandle(website.installer);website.installer=nullptr;if(code==0||code==3010)website.create();else website.error("The website renderer could not install. Reconnect and press Retry.");}
}
extern "C" int ep_site_state(){return website.state;}
extern "C" void ep_site_show(int visible){website.show(visible!=0);}
extern "C" int ep_site_pop(char *output,int capacity){if(website.events.empty())return 0;auto &s=website.events.front();if((int)s.size()+1>capacity){SecureZeroMemory(s.data(),s.size());website.events.pop_front();return 0;}int n=(int)s.size();memcpy(output,s.c_str(),n+1);SecureZeroMemory(s.data(),s.size());website.events.pop_front();return n;}
extern "C" void ep_site_post(const char *value){if(website.view)website.view->PostWebMessageAsJson(wide(value).c_str());}
extern "C" void ep_site_execute(const char *value){if(website.view)website.view->ExecuteScript(wide(value).c_str(),nullptr);}
extern "C" void ep_site_retry(){if(website.view){website.state=0;website.view->Reload();}else{website.installed=false;website.create();}}
extern "C" void ep_site_capture(const char *path){
    if(!website.view)return;ComPtr<IStream> stream;auto file=wide(path);if(FAILED(SHCreateStreamOnFileEx(file.c_str(),STGM_CREATE|STGM_WRITE|STGM_SHARE_EXCLUSIVE,FILE_ATTRIBUTE_NORMAL,TRUE,nullptr,&stream)))return;
    website.view->CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,stream.Get(),Callback<ICoreWebView2CapturePreviewCompletedHandler>([stream](HRESULT h)->HRESULT{stream->Commit(STGC_DEFAULT);website.event({{"kind","capture"},{"ok",SUCCEEDED(h)}});return S_OK;}).Get());
}
extern "C" void ep_site_close(){website.alive=false;if(website.loggingOut)website.clearCookie();if(website.controller)website.controller->Close();website.view.Reset();website.cookies.Reset();website.controller.Reset();website.environment.Reset();if(website.installer)CloseHandle(website.installer);website.installer=nullptr;for(auto &s:website.events)SecureZeroMemory(s.data(),s.size());website.events.clear();if(website.com)CoUninitialize();website.com=false;}
