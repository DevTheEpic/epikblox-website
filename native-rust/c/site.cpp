#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <atomic>
#include <algorithm>
#include <vector>
#include <chrono>
#include <cstring>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <filesystem>
#include <fstream>
#include <functional>
#include <map>
#include <regex>
#include <mutex>
#include <thread>
#include "include/cef_app.h"
#include "include/cef_browser.h"
#include "include/cef_browser_process_handler.h"
#include "include/cef_command_line.h"
#include "include/cef_client.h"
#include "include/cef_cookie.h"
#include "include/cef_download_handler.h"
#include "include/cef_parser.h"
#include "include/cef_request_handler.h"
#include "include/cef_request_context.h"
#include "include/cef_resource_handler.h"
#include "include/cef_resource_request_handler.h"
#include "include/cef_v8.h"
#include "include/cef_task.h"
#include "include/cef_devtools_message_observer.h"
#include "include/cef_image.h"
#include "../../native-desktop/vendor/json.hpp"
using json=nlohmann::json;
namespace fs=std::filesystem;
static std::wstring wide(const std::string &s){int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),(int)s.size(),nullptr,0);std::wstring out(n,0);if(n)MultiByteToWideChar(CP_UTF8,0,s.data(),(int)s.size(),out.data(),n);return out;}
static bool own(const std::string &url,const std::string &origin){return url==origin||url.rfind(origin+"/",0)==0;}
static std::string localURL(const std::string &url,const std::string &origin){
 // Published pages can contain absolute public-site links. Keep their requests
 // and redirects on the app's direct account origin, including POST bodies.
 static const std::string publicSite="https://epikblox-website.justusguy421.workers.dev";
 return own(url,publicSite)?origin+url.substr(publicSite.size()):url;
}
static std::string read(const fs::path &file){std::ifstream f(file,std::ios::binary);return std::string(std::istreambuf_iterator<char>(f),{});}
static void diag(const std::string &stage){const char *file=std::getenv("EPIK_DIAGNOSTIC");if(file){std::ofstream out(fs::path(wide(file+std::string(".process.txt"))),std::ios::app);out<<GetCurrentProcessId()<<" "<<stage<<"\n";}}
static bool safePath(const std::string &p){if(p.empty()||p[0]!='/'||p.find('\0')!=std::string::npos||p.find_first_of("\\%\r\n")!=std::string::npos)return false;for(const auto &part:fs::path(p.substr(1)))if(part==L".."||part==L".")return false;return true;}
class UIAction:public CefTask{std::function<void()> action;public:explicit UIAction(std::function<void()> a):action(std::move(a)){}void Execute() override{action();}IMPLEMENT_REFCOUNTING(UIAction);};
static void onUI(std::function<void()> action){CefPostTask(TID_UI,new UIAction(std::move(action)));}
struct Interface {
 HWND window=nullptr;fs::path data,binaries;std::string origin,agent,script,initialCookie;json files;
 CefRefPtr<CefBrowser> browser;CefRefPtr<CefFrame> frame;CefRefPtr<CefCookieManager> cookies;CefRefPtr<CefRegistration> observer;
 std::mutex mutex;std::deque<std::string> events;std::atomic<bool> alive{false},loggingOut{false};
 std::atomic<bool> captureNextJoin{false};std::atomic<unsigned> generation{0};
 bool initialized=false,visible=true,firstPaint=false,paintVerified=false;
 int state=0,paintRequest=0; ULONGLONG nextPaintProbe=0; RECT bounds{};
 std::map<int,fs::path> captures;int captureId=100;std::vector<std::string> pendingLaunches;
 void event(const json &j){std::lock_guard<std::mutex> lock(mutex);if(alive&&events.size()<64)events.push_back(j.dump());}
 void error(const char *message){state=-1;event({{"kind","error"},{"message",message}});}
 void clearSaved(){DeleteFileW((data/L"native-session.bin").c_str());}
 void clearCookie(){if(cookies){cookies->DeleteCookies(origin,origin.rfind("http:",0)==0?"fixture":"__Host-epikblox_session",nullptr);cookies->DeleteCookies("https://epikblox-website.justusguy421.workers.dev","__Host-epikblox_session",nullptr);cookies->FlushStore(nullptr);}clearSaved();}
 bool game(const std::string &value){auto url=localURL(value,origin);if(url.rfind("epikblox://",0)==0)return true;if(!own(url,origin))return false;auto p=url.substr(origin.size());return p.rfind("/play/",0)==0||p.rfind("/new/play/",0)==0||((p.rfind("/build?",0)==0||p.rfind("/new/build?",0)==0)&&p.find("game=")!=std::string::npos);}
 void session(const json &message);
 void installCookie();
 void navigate(const std::string &value){auto url=localURL(value,origin);if(game(url)){session({{"action","play"},{"url",url}});return;}if(own(url,origin)){if(browser)browser->GetMainFrame()->LoadURL(url);}else if(url.rfind("https://",0)==0||url.rfind("http://",0)==0)ShellExecuteW(window,L"open",wide(url).c_str(),nullptr,nullptr,SW_SHOWNORMAL);}
 void execute(const std::string &code){diag(CefCurrentlyOn(TID_UI)?"host-execute-ui":"host-execute-other");onUI([this,code]{if(!alive||!frame||!frame->IsValid()){diag("host-execute-no-frame");return;}if(!own(frame->GetURL(),origin)){diag("host-execute-untrusted");return;}auto m=CefProcessMessage::Create("epik-execute");m->GetArgumentList()->SetString(0,code);frame->SendProcessMessage(PID_RENDERER,m);diag("host-execute-sent");});}
} ui;
class CookieVisitor:public CefCookieVisitor {
 json message;unsigned generation;std::string header;
 public:
 CookieVisitor(json m,unsigned g):message(std::move(m)),generation(g){}
 ~CookieVisitor() override {if(!ui.alive||(generation!=ui.generation&&message.value("action",std::string())!="logout")||(ui.loggingOut&&message.value("action",std::string())=="session"))return;diag(header.empty()?"native-cookie-empty":"native-cookie-present");ui.event({{"kind","request"},{"message",message},{"cookie",header}});if(!header.empty())SecureZeroMemory(header.data(),header.size());}
 bool Visit(const CefCookie &cookie,int,int,bool&) override {auto name=CefString(&cookie.name).ToString(),value=CefString(&cookie.value).ToString();if(value.size()<=2048&&(name=="__Host-epikblox_session"||(ui.origin.rfind("http:",0)==0&&name=="fixture")))header=name+"="+value;return true;}
 IMPLEMENT_REFCOUNTING(CookieVisitor);
};
void Interface::session(const json &message){if(cookies)cookies->VisitUrlCookies(origin,true,new CookieVisitor(message,generation));else event({{"kind","request"},{"message",message},{"cookie",""}});}
class LocalResource:public CefResourceHandler {
 std::string bytes,mime;size_t offset=0;int status;
 public:
 LocalResource(fs::path file,std::string type,int code=200):bytes(read(file)),mime(std::move(type)),status(code){}
 LocalResource(const fs::path &pack,const json &entry,int code):mime(entry.value("type","application/octet-stream")),status(code){
  std::ifstream source(pack,std::ios::binary|std::ios::ate);
  auto begin=entry.value("offset",int64_t(-1)),size=entry.value("size",int64_t(-1));
  auto end=source?static_cast<int64_t>(source.tellg()):int64_t(-1);
  if(begin<0||size<0||size>64*1024*1024||begin>end||size>end-begin){status=500;return;}
  source.seekg(begin);bytes.resize(static_cast<size_t>(size));
  if(size&&!source.read(bytes.data(),size)){bytes.clear();status=500;}
 }
 bool Open(CefRefPtr<CefRequest>,bool &handle,CefRefPtr<CefCallback>) override {handle=true;return true;}
 void GetResponseHeaders(CefRefPtr<CefResponse> response,int64_t &length,CefString&) override {response->SetStatus(status);response->SetMimeType(mime);response->SetHeaderByName("X-EpikBlox-UI","bundled",true);response->SetHeaderByName("Cache-Control","no-store",true);length=bytes.size();}
 bool Read(void *output,int length,int &count,CefRefPtr<CefResourceReadCallback>) override {count=(int)std::min((size_t)length,bytes.size()-offset);if(count){memcpy(output,bytes.data()+offset,count);offset+=count;}return count>0;}
 void Cancel() override {}
 IMPLEMENT_REFCOUNTING(LocalResource);
};
class LocalRequests:public CefResourceRequestHandler {
 bool navigation;
 public:
 explicit LocalRequests(bool n):navigation(n){}
 ReturnValue OnBeforeResourceLoad(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame>,CefRefPtr<CefRequest> request,CefRefPtr<CefCallback>) override {
  auto url=request->GetURL().ToString(),mapped=localURL(url,ui.origin);if(mapped!=url)request->SetURL(mapped);return RV_CONTINUE;
 }
 void OnResourceRedirect(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame>,CefRefPtr<CefRequest>,CefRefPtr<CefResponse>,CefString &url) override {url=localURL(url.ToString(),ui.origin);}
 CefRefPtr<CefResourceHandler> GetResourceHandler(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame>,CefRefPtr<CefRequest> request) override {
  auto url=request->GetURL().ToString(),method=request->GetMethod().ToString();if(!own(url,ui.origin)||(method!="GET"&&method!="HEAD"))return nullptr;
  auto p=url.substr(ui.origin.size());p=p.substr(0,p.find_first_of("?#"));if(p.empty())p="/";p=CefURIDecode(p,true,UU_SPACES).ToString();if(!safePath(p)||p=="/api"||p.rfind("/api/",0)==0)return nullptr;
  if(p=="/download/Epikblox.zip"||p=="/download/bundle.json"||p.rfind("/download/bundles/",0)==0)return nullptr;
  std::string key=p;
  if(!ui.files.contains(key)&&(navigation||p.find('.')==std::string::npos)){
   auto canonical=p;if(canonical.rfind("/new/",0)==0)canonical=canonical.substr(4);if(canonical.size()>1&&canonical.back()=='/')canonical.pop_back();
   if(canonical=="/"||canonical=="/home"||canonical=="/new")key="/new/index.html";
   else if(std::regex_match(canonical,std::regex("/users/[0-9]+/inventory"))||canonical=="/inventory")key="/_native/inventory.html";
   else if(canonical=="/build")key="/_native/build.html";
   else if(canonical=="/admin")key="/_native/admin.html";
   else if(canonical=="/appeals")key="/_native/appeals.html";
   else if(std::regex_match(canonical,std::regex("/games/([0-9]+(/[^/]+)?|community/[a-f0-9-]{36})")))key="/_native/community.html";
   else if(canonical.rfind("/users/",0)==0&&canonical.find('/',7)==std::string::npos)key="/new/users/index.html";
   else {key="/new"+canonical+"/index.html";if(!ui.files.contains(key))key=canonical+"/index.html";}
   if(!ui.files.contains(key))key="/404/index.html";
  }
  if(!ui.files.contains(key))return nullptr;
  if(ui.files[key].contains("offset"))return new LocalResource(ui.binaries/L"ui"/L"interface.pak",ui.files[key],navigation&&key=="/404/index.html"?404:200);
  return new LocalResource(ui.binaries/L"ui"/fs::path(wide(key.substr(1))),ui.files[key].value("type","application/octet-stream"),navigation&&key=="/404/index.html"?404:200);
 }
 IMPLEMENT_REFCOUNTING(LocalRequests);
};
class NativeBinding:public CefV8Handler {
 public:
 bool Execute(const CefString&,CefRefPtr<CefV8Value>,const CefV8ValueList &args,CefRefPtr<CefV8Value> &value,CefString&) override {
  auto context=CefV8Context::GetCurrentContext();if(!context||!context->GetFrame()->IsMain()||args.size()!=1||!args[0]->IsString())return false;auto text=args[0]->GetStringValue().ToString();if(text.size()>16384)return false;
  auto m=CefProcessMessage::Create("epik-request");m->GetArgumentList()->SetString(0,text);context->GetFrame()->SendProcessMessage(PID_BROWSER,m);value=CefV8Value::CreateBool(true);return true;
 }
 IMPLEMENT_REFCOUNTING(NativeBinding);
};
class PageApp:public CefApp,public CefRenderProcessHandler,public CefBrowserProcessHandler {
 std::map<int,std::pair<std::string,std::string>> pages;
 public:
 void OnBeforeCommandLineProcessing(const CefString &processType,CefRefPtr<CefCommandLine> command) override {
  // CEF is embedded beside a separate Mesa/D3D12 game renderer. Give the
  // website a software compositor so its GPU child cannot strand a white HWND.
  if(processType.empty()){
   command->AppendSwitch("disable-gpu");
   command->AppendSwitch("disable-gpu-compositing");
  }
 }
 CefRefPtr<CefRenderProcessHandler> GetRenderProcessHandler() override {return this;}
 CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override {return this;}
 bool OnAlreadyRunningAppRelaunch(CefRefPtr<CefCommandLine> command,const CefString&) override {
  if(command->HasSwitch("capture-next-game")) ui.captureNextJoin.store(true);
  CefCommandLine::ArgumentList args;command->GetArguments(args);for(const auto &arg:args)if(ui.game(arg)){ui.pendingLaunches.push_back(arg.ToString());break;}
  if(ui.window){ShowWindow(ui.window,IsIconic(ui.window)?SW_RESTORE:SW_SHOW);SetForegroundWindow(ui.window);if(ui.visible&&ui.browser)ui.browser->GetHost()->SetFocus(true);else SetFocus(ui.window);}
  return true;
 }
 void OnBrowserCreated(CefRefPtr<CefBrowser> browser,CefRefPtr<CefDictionaryValue> extra) override {diag(extra?"renderer-created-config":"renderer-created-empty");if(extra)pages[browser->GetIdentifier()]={extra->GetString("origin"),extra->GetString("script")};}
 void OnBrowserDestroyed(CefRefPtr<CefBrowser> browser) override {pages.erase(browser->GetIdentifier());}
 void inject(CefRefPtr<CefBrowser> browser,CefRefPtr<CefFrame> frame,CefRefPtr<CefV8Context> context){
  auto it=pages.find(browser->GetIdentifier());if(it==pages.end()||!frame->IsMain()||!context||!own(frame->GetURL(),it->second.first)||!context->Enter()){diag("bridge-injection-pending");return;}diag("bridge-injection-entered");
  context->GetGlobal()->SetValue("__epikSend",CefV8Value::CreateFunction("__epikSend",new NativeBinding()),static_cast<cef_v8_propertyattribute_t>(V8_PROPERTY_ATTRIBUTE_READONLY|V8_PROPERTY_ATTRIBUTE_DONTDELETE));
  CefRefPtr<CefV8Value> result;CefRefPtr<CefV8Exception> error;
  if(!context->Eval(it->second.second,frame->GetURL(),0,result,error)&&error){diag("bridge-eval-error");auto m=CefProcessMessage::Create("epik-bridge-error");m->GetArgumentList()->SetString(0,error->GetMessage());frame->SendProcessMessage(PID_BROWSER,m);}else diag("bridge-eval-success");
  context->Exit();
 }
 void OnContextCreated(CefRefPtr<CefBrowser> browser,CefRefPtr<CefFrame> frame,CefRefPtr<CefV8Context> context) override {inject(browser,frame,context);}
 bool OnProcessMessageReceived(CefRefPtr<CefBrowser> browser,CefRefPtr<CefFrame> frame,CefProcessId source,CefRefPtr<CefProcessMessage> message) override {
  if(source!=PID_BROWSER||!frame->IsMain())return false;
  if(message->GetName()=="epik-config"){pages[browser->GetIdentifier()]={message->GetArgumentList()->GetString(0).ToString(),message->GetArgumentList()->GetString(1).ToString()};inject(browser,frame,frame->GetV8Context());return true;}
  if(message->GetName()!="epik-execute")return false;
  auto it=pages.find(browser->GetIdentifier());auto context=frame->GetV8Context();if(it==pages.end()||!own(frame->GetURL(),it->second.first)||!context||!context->Enter()){diag("renderer-execute-unavailable");return true;}
  CefRefPtr<CefV8Value> result;CefRefPtr<CefV8Exception> error;if(!context->Eval(message->GetArgumentList()->GetString(0),frame->GetURL(),0,result,error)&&error){diag("renderer-execute-error");auto m=CefProcessMessage::Create("epik-bridge-error");m->GetArgumentList()->SetString(0,error->GetMessage());frame->SendProcessMessage(PID_BROWSER,m);}else diag("renderer-execute-success");context->Exit();return true;
 }
 IMPLEMENT_REFCOUNTING(PageApp);
};
// The embedded page is a child HWND. Release keyboard focus when handing the
// window to the game, including when a protocol launch beats browser creation.
static void applyPageVisibility(CefRefPtr<CefBrowser> browser,bool roleChanged=true) {
 auto host = browser->GetHost();
 HWND child = host->GetWindowHandle();
 const bool foreground = GetForegroundWindow() == ui.window;
 const bool ready = ui.visible && ui.firstPaint && ui.state>=0;
 if (!ready) host->SetFocus(false);
 EnableWindow(child, ready);
 ShowWindow(child, ready ? SW_SHOWNA : SW_HIDE);
 host->SetAudioMuted(!ui.visible);
 if(roleChanged){auto params = CefDictionaryValue::Create();
 params->SetString("state", ui.visible ? "active" : "frozen");
 host->ExecuteDevToolsMethod(0, "Page.setWebLifecycleState", params);}
 if (foreground) {
  if (ready) host->SetFocus(true);
  else SetFocus(ui.window);
 }
}
class PageClient:public CefClient,public CefFocusHandler,public CefLifeSpanHandler,public CefLoadHandler,public CefRequestHandler,public CefKeyboardHandler,public CefContextMenuHandler,public CefDevToolsMessageObserver,public CefDisplayHandler,public CefDownloadHandler {
 public:
 CefRefPtr<CefFocusHandler> GetFocusHandler() override {return this;}
 bool OnSetFocus(CefRefPtr<CefBrowser>, FocusSource) override {return !ui.visible || ui.state != 1;}
 CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override {return this;}CefRefPtr<CefLoadHandler> GetLoadHandler() override {return this;}CefRefPtr<CefRequestHandler> GetRequestHandler() override {return this;}CefRefPtr<CefKeyboardHandler> GetKeyboardHandler() override {return this;}CefRefPtr<CefContextMenuHandler> GetContextMenuHandler() override {return this;}
 CefRefPtr<CefDisplayHandler> GetDisplayHandler() override {return this;}
 CefRefPtr<CefDownloadHandler> GetDownloadHandler() override {return this;}
 bool CanDownload(CefRefPtr<CefBrowser>,const CefString &url,const CefString &method) override {return method=="GET"&&(own(url,ui.origin)||url.ToString().rfind("blob:"+ui.origin+"/",0)==0);}
 bool OnBeforeDownload(CefRefPtr<CefBrowser>,CefRefPtr<CefDownloadItem>,const CefString&,CefRefPtr<CefBeforeDownloadCallback> callback) override {callback->Continue("",true);return true;}
 bool OnConsoleMessage(CefRefPtr<CefBrowser>,cef_log_severity_t level,const CefString &message,const CefString &source,int line) override {if(level>=LOGSEVERITY_WARNING&&std::getenv("EPIK_DIAGNOSTIC"))fprintf(stderr,"UI script %s:%d: %s\n",source.ToString().c_str(),line,message.ToString().c_str());return false;}
 void config(CefRefPtr<CefFrame> frame){auto m=CefProcessMessage::Create("epik-config");m->GetArgumentList()->SetString(0,ui.origin);m->GetArgumentList()->SetString(1,ui.script);frame->SendProcessMessage(PID_RENDERER,m);}
 void OnLoadStart(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame> frame,cef_transition_type_t) override {if(frame->IsMain()){ui.frame=frame;ui.state=0;ui.event({{"kind","loading"}});config(frame);}}
 void OnAfterCreated(CefRefPtr<CefBrowser> browser) override {ui.browser=browser;applyPageVisibility(browser,!ui.visible);ui.cookies=browser->GetHost()->GetRequestContext()->GetCookieManager(nullptr);ui.installCookie();ui.observer=browser->GetHost()->AddDevToolsMessageObserver(this);diag("browser-created");}
 void OnBeforeClose(CefRefPtr<CefBrowser>) override {diag("browser-closing");ui.observer=nullptr;ui.frame=nullptr;ui.browser=nullptr;}
 bool OnBeforePopup(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame>,int,const CefString &url,const CefString&,cef_window_open_disposition_t,bool,const CefPopupFeatures&,CefWindowInfo&,CefRefPtr<CefClient>&,CefBrowserSettings&,CefRefPtr<CefDictionaryValue>&,bool*) override {ui.navigate(url);return true;}
 bool OnBeforeBrowse(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame> frame,CefRefPtr<CefRequest> request,bool,bool) override {
  auto url=localURL(request->GetURL().ToString(),ui.origin);if(!frame->IsMain())return !(own(url,ui.origin)||url.rfind("https://",0)==0||url=="about:blank"||url=="about:srcdoc");
  if(ui.game(url)){ui.session({{"action","play"},{"url",url}});return true;}
  if(own(url,ui.origin)&&url.find("/api/account/discord/browser")!=std::string::npos){ShellExecuteW(ui.window,L"open",wide(ui.origin+"/account?discord=browser#discord-settings").c_str(),nullptr,nullptr,SW_SHOWNORMAL);return true;}
  if(!own(url,ui.origin)){ui.navigate(url);return true;}ui.generation++;ui.loggingOut=false;return false;
 }
 CefRefPtr<CefResourceRequestHandler> GetResourceRequestHandler(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame>,CefRefPtr<CefRequest> request,bool navigation,bool,const CefString&,bool &disable) override {
  if(!own(localURL(request->GetURL().ToString(),ui.origin),ui.origin))return nullptr;disable=false;return new LocalRequests(navigation);
 }
 void OnLoadEnd(CefRefPtr<CefBrowser> browser,CefRefPtr<CefFrame> frame,int status) override {if(frame->IsMain()&&ui.alive){ui.browser=browser;ui.frame=frame;diag("main-frame-loaded");if(status<200||(status>=400&&status!=404)||!own(frame->GetURL().ToString(),ui.origin)){ui.error("The local interface could not load. Press Retry.");applyPageVisibility(browser,false);return;}config(frame);ui.state=1;if(!ui.firstPaint){ui.firstPaint=true;applyPageVisibility(browser,false);}auto url=frame->GetURL().ToString(),path=own(url,ui.origin)?url.substr(ui.origin.size()):std::string();path=path.substr(0,path.find_first_of("?#"));ui.event({{"kind","loaded"},{"bundled",true},{"status",status},{"path",path}});}}
 void OnLoadError(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame> frame,ErrorCode code,const CefString&,const CefString&) override {if(frame->IsMain()&&code!=ERR_ABORTED){ui.error("The local interface could not load. Press Retry.");ui.firstPaint=false;if(ui.browser)applyPageVisibility(ui.browser,false);}}
 bool OnProcessMessageReceived(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame> frame,CefProcessId source,CefRefPtr<CefProcessMessage> message) override {
  if(!ui.alive||source!=PID_RENDERER||!frame->IsMain()||!own(frame->GetURL(),ui.origin))return false;
  ui.frame=frame;
  if(message->GetName()=="epik-bridge-error"){if(std::getenv("EPIK_DIAGNOSTIC"))fprintf(stderr,"Interface bridge: %s\n",message->GetArgumentList()->GetString(0).ToString().c_str());return true;}
  if(message->GetName()!="epik-request")return false;
  diag("native-request");
  auto text=message->GetArgumentList()->GetString(0).ToString();if(text.size()>16384)return true;
  try{auto m=json::parse(text);if(!m.is_object())return true;auto action=m.value("action",std::string());if(action=="logout"){ui.loggingOut=true;ui.clearSaved();}if(action=="play"||action=="session"||action=="logout")ui.session(m);else ui.event({{"kind","request"},{"message",m}});}catch(...){}return true;
 }
 bool OnPreKeyEvent(CefRefPtr<CefBrowser>,const CefKeyEvent &event,CefEventHandle,bool*) override {if(event.windows_key_code==VK_F7 && event.type==KEYEVENT_RAWKEYDOWN && !(event.modifiers&EVENTFLAG_IS_REPEAT)){ui.event({{"kind","native-lobby"}});return true;}if(event.windows_key_code!=VK_F11||event.modifiers&(EVENTFLAG_CONTROL_DOWN|EVENTFLAG_ALT_DOWN|EVENTFLAG_SHIFT_DOWN))return false;if(event.type==KEYEVENT_RAWKEYDOWN&&!(event.modifiers&EVENTFLAG_IS_REPEAT))ui.event({{"kind","request"},{"message",{{"action","fullscreen"}}}});return true;}
 void OnBeforeContextMenu(CefRefPtr<CefBrowser>,CefRefPtr<CefFrame>,CefRefPtr<CefContextMenuParams>,CefRefPtr<CefMenuModel> model) override {model->Clear();}
 void OnDevToolsMethodResult(CefRefPtr<CefBrowser>,int id,bool success,const void *data,size_t size) override {
  if(id==ui.paintRequest && id>0){
   ui.paintRequest=0;
   try {
    if(success && size<16*1024*1024){
     auto out=json::parse((const char*)data,(const char*)data+size);
     auto png=CefBase64Decode(out.at("data").get<std::string>());
     if(png && png->GetSize()<8*1024*1024){
      std::vector<unsigned char> bytes(png->GetSize());png->GetData(bytes.data(),bytes.size(),0);
      auto image=CefImage::CreateImage();int width=0,height=0;
      if(image->AddPNG(1.0f,bytes.data(),bytes.size())){
       auto bitmap=image->GetAsBitmap(1.0f,CEF_COLOR_TYPE_RGBA_8888,CEF_ALPHA_TYPE_OPAQUE,width,height);
       if(bitmap && width>16 && height>16 && bitmap->GetSize()<=32*1024*1024){
        bytes.resize(bitmap->GetSize());bitmap->GetData(bytes.data(),bytes.size(),0);
        int lo=255,hi=0,distinct=0,base=-1;
        for(int y=height/12;y<height*11/12;y+=std::max(1,height/48)){
         for(int x=width/16;x<width*15/16;x+=std::max(1,width/72)){
          size_t i=(size_t(y)*width+x)*4;
          if(i+2>=bytes.size())continue;
          int level=(int(bytes[i])*3+int(bytes[i+1])*6+int(bytes[i+2]))/10;
          if(base<0)base=level;
          lo=std::min(lo,level);hi=std::max(hi,level);
          if(std::abs(level-base)>20)distinct++;
         }
        }
        if(hi-lo>28 && distinct>=14){ui.paintVerified=true;ui.event({{"kind","lobby-painted"}});}
       }
      }
     }
    }
   }catch(...){}
   return;
  }
  auto it=ui.captures.find(id);if(it==ui.captures.end())return;bool saved=false;
  try{if(success){auto result=json::parse((const char*)data,(const char*)data+size);auto bytes=CefBase64Decode(result.at("data").get<std::string>());if(bytes){std::vector<char> buffer(bytes->GetSize());bytes->GetData(buffer.data(),buffer.size(),0);std::ofstream out(it->second,std::ios::binary);out.write(buffer.data(),buffer.size());saved=out.good();}}}catch(...){}
  ui.captures.erase(it);ui.event({{"kind","capture"},{"ok",saved}});
 }
 IMPLEMENT_REFCOUNTING(PageClient);
};
static CefRefPtr<PageApp> app;
extern "C" int ep_site_process(){auto command=CefCommandLine::CreateCommandLine();command->InitFromString(GetCommandLineW());diag("process-type="+command->GetSwitchValue("type").ToString());app=new PageApp();CefMainArgs args(GetModuleHandleW(nullptr));return CefExecuteProcess(args,app,nullptr);}
extern "C" int ep_site_init(void *window,const char *folder,const char *origin,const char *agent,const char *script,const char *initialCookie){
 ui.window=(HWND)window;ui.data=wide(folder);ui.origin=origin;ui.agent=agent;ui.script=script;ui.initialCookie=initialCookie?initialCookie:"";ui.alive=true;
 wchar_t file[32768];GetModuleFileNameW(nullptr,file,32768);ui.binaries=fs::path(file).parent_path();
 try{ui.files=json::parse(read(ui.binaries/L"ui"/L"manifest.json")).at("files");if(ui.files.empty())throw std::runtime_error("empty");fs::create_directories(ui.data/L"Interface");}catch(...){ui.error("Bundled interface files are missing. Extract the complete Epikblox ZIP and try again.");return 0;}
 CefSettings settings;settings.no_sandbox=true;settings.persist_session_cookies=true;CefString(&settings.root_cache_path)=fs::absolute(ui.data/L"Interface").wstring();CefString(&settings.cache_path)=fs::absolute(ui.data/L"Interface"/L"Profile").wstring();CefString(&settings.resources_dir_path)=ui.binaries.wstring();CefString(&settings.locales_dir_path)=(ui.binaries/L"locales").wstring();CefString(&settings.log_file)=(ui.data/L"Interface"/L"renderer.log").wstring();CefString(&settings.user_agent_product)=ui.agent;settings.log_severity=LOGSEVERITY_ERROR;
 CefMainArgs args(GetModuleHandleW(nullptr));if(!app)app=new PageApp();if(!CefInitialize(args,settings,app,nullptr)){if(CefGetExitCode()==CEF_RESULT_CODE_NORMAL_EXIT_PROCESS_NOTIFIED)return 2;ui.error("The bundled interface renderer could not start.");return 0;}ui.initialized=true;
 ui.cookies=CefCookieManager::GetGlobalManager(nullptr);
 SetWindowLongPtrW(ui.window,GWL_STYLE,GetWindowLongPtrW(ui.window,GWL_STYLE)|WS_CLIPCHILDREN);GetClientRect(ui.window,&ui.bounds);
 CefWindowInfo info;info.SetAsChild(ui.window,CefRect(0,0,ui.bounds.right,ui.bounds.bottom));info.runtime_style=CEF_RUNTIME_STYLE_ALLOY;CefBrowserSettings browserSettings;auto extra=CefDictionaryValue::Create();extra->SetString("origin",ui.origin);extra->SetString("script",ui.script);
 auto browser=CefBrowserHost::CreateBrowserSync(info,new PageClient(),ui.origin+(initialCookie&&*initialCookie?"/home":"/signup"),browserSettings,extra,nullptr);if(!browser){ui.error("The bundled interface window could not start.");return 0;}return 1;
}
void Interface::installCookie(){
 std::string name=origin.rfind("http:",0)==0?"fixture":"__Host-epikblox_session",prefix=name+"=";auto start=initialCookie.find(prefix);
 if(start!=std::string::npos){auto value=initialCookie.substr(start+prefix.size());value=value.substr(0,value.find(';'));CefCookie cookie;CefString(&cookie.name)=name;CefString(&cookie.value)=value;CefString(&cookie.domain)="";CefString(&cookie.path)="/";cookie.httponly=true;cookie.secure=origin.rfind("https:",0)==0;cookie.same_site=CEF_COOKIE_SAME_SITE_LAX_MODE;cookie.has_expires=true;CefBaseTime expires=CefBaseTime::Now();expires.val+=400LL*86400*1000000;cookie.expires=expires;cookies->SetCookie(origin,cookie,nullptr);SecureZeroMemory(value.data(),value.size());}if(!initialCookie.empty())SecureZeroMemory(initialCookie.data(),initialCookie.size());initialCookie.clear();
}
extern "C" void ep_site_tick(){if(!ui.initialized)return;CefDoMessageLoopWork();if(!ui.browser)return;if(!ui.pendingLaunches.empty()){auto url=ui.pendingLaunches.back();ui.pendingLaunches.clear();ui.session({{"action","play"},{"url",url}});}RECT next;GetClientRect(ui.window,&next);if(!EqualRect(&next,&ui.bounds)){ui.bounds=next;SetWindowPos(ui.browser->GetHost()->GetWindowHandle(),nullptr,0,0,next.right,next.bottom,SWP_NOZORDER|SWP_NOACTIVATE);ui.browser->GetHost()->NotifyMoveOrResizeStarted();}}
extern "C" void ep_site_probe_paint(){
 if(!ui.browser||!ui.visible||ui.paintVerified||ui.paintRequest||ui.state!=1)return;
 const auto now=GetTickCount64();if(now<ui.nextPaintProbe)return;ui.nextPaintProbe=now+750;
 auto params=CefDictionaryValue::Create();params->SetString("format","png");
 const int id=ui.browser->GetHost()->ExecuteDevToolsMethod(0,"Page.captureScreenshot",params);
 if(id>0)ui.paintRequest=id;
}
extern "C" int ep_site_take_capture_next_join(){return ui.captureNextJoin.exchange(false) ? 1 : 0;}
extern "C" int ep_site_state(){return ui.state;}
extern "C" void ep_site_show(int visible) {
 const bool wanted = visible != 0;
 if (ui.visible == wanted) return;
 ui.visible = wanted;
 if (ui.browser) applyPageVisibility(ui.browser);
}
extern "C" int ep_site_pop(char *output,int capacity){std::lock_guard<std::mutex> lock(ui.mutex);if(ui.events.empty())return 0;auto &s=ui.events.front();int n=(int)s.size();if(n+1>capacity)n=0;if(n)memcpy(output,s.c_str(),n+1);SecureZeroMemory(s.data(),s.size());ui.events.pop_front();return n;}
extern "C" void ep_site_post(const char *value){try{auto m=json::parse(value);if(m.value("kind",std::string())=="response"&&m.value("ok",false)&&m.contains("value")&&m["value"].value("signedOut",false))ui.clearCookie();ui.execute("window.dispatchEvent(new MessageEvent('epik-native-reply',{data:"+m.dump()+"}));");}catch(...){}}
extern "C" void ep_site_execute(const char *value){ui.execute(value);}
extern "C" void ep_site_retry(){if(ui.browser){ui.state=0;ui.firstPaint=false;applyPageVisibility(ui.browser,false);ui.browser->Reload();}}
extern "C" void ep_site_capture(const char *path){onUI([file=fs::path(wide(path))]{if(!ui.browser){diag("capture-no-browser");return;}auto params=CefDictionaryValue::Create();params->SetString("format","png");int sent=ui.browser->GetHost()->ExecuteDevToolsMethod(0,"Page.captureScreenshot",params);if(sent>0)ui.captures[sent]=file;else ui.event({{"kind","capture"},{"ok",false}});diag(sent?"capture-requested":"capture-unavailable");});}
extern "C" void ep_site_close(){if(!ui.initialized)return;if(ui.loggingOut)ui.clearCookie();ui.cookies->FlushStore(nullptr);if(ui.browser)ui.browser->GetHost()->CloseBrowser(true);for(int i=0;i<500&&ui.browser;i++){CefDoMessageLoopWork();std::this_thread::sleep_for(std::chrono::milliseconds(10));}ui.alive=false;ui.cookies=nullptr;ui.observer=nullptr;ui.captures.clear();if(!ui.browser){CefShutdown();ui.initialized=false;}app=nullptr;std::lock_guard<std::mutex> lock(ui.mutex);for(auto &s:ui.events)SecureZeroMemory(s.data(),s.size());ui.events.clear();}
