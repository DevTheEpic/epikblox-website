#include "StdAfx.h"
#include "ClassicGame.h"
#include "ClassicWindow.h"
#include "ClassicProtocol.h"
#include "ClassicNetwork.h"
#include "ClassicPlayerWindow.h"
#include <sstream>
#include "ClassicOutfit.h"
#include "ClassicPlaces.h"
#include "EpikbloxWnd.h"
#include "Workspace.h"
#include "humanoid/Humanoid.h"
#include "network/Player.h"
#include "network/Players.h"
#include "security/SecurityContext.h"
#include "util/RunStateOwner.h"
#include "v8datamodel/ModelInstance.h"
#include "script/ScriptContext.h"
#include "v8datamodel/GuiBuilder.h"
#include "v8datamodel/Value.h"
#include <fstream>
#include <shellapi.h>
#include <shlwapi.h>

namespace ClassicGame {
void startSimulation(const boost::shared_ptr<RBX::DataModel>& model) {
    RBX::Security::Impersonator identity(RBX::Security::LocalGUI);
    RBX::DataModel::Lock lock(model);
    RBX::Network::Players* players=model->create<RBX::Network::Players>();
    model->create<RBX::RunService>()->run();
    if(!players->getLocalPlayer())players->createLocalPlayer(0);
    if(!players->getLocalPlayer()->getCharacter())players->getLocalPlayer()->loadCharacter();
}
static DWORD respawnAt;
static RBX::Network::Player* local(RBX::DataModel* dm){RBX::Network::Players* players=dm->find<RBX::Network::Players>();return players?players->getLocalPlayer():NULL;}
bool playerMode()
{
    static int mode=-1;
    if(mode<0){wchar_t exe[MAX_PATH];GetModuleFileNameW(NULL,exe,MAX_PATH);mode=!_wcsicmp(PathFindFileNameW(exe),L"EPIKBLOX Player.exe");}
    return mode!=0;
}
static std::wstring quoted(const std::wstring& value){
    std::wstring out=L"\"";unsigned slash=0;
    for(size_t i=0;i<value.size();++i){if(value[i]==L'\\'){++slash;continue;}out.append(value[i]==L'"'?2*slash+1:slash,L'\\');slash=0;out+=value[i];}
    out.append(2*slash,L'\\');return out+L"\"";
}
extern "C" void ep_discord_start_for_role(DWORD,BOOL);
class GameFrame:public CFrameWnd {
    CEpikbloxWnd* viewport;
    CComPtr<CComObject<CWorkspace> > world;
    HANDLE shell;
    DWORD shellPid;
    HWND lobby;
    bool joining,hasLobby,full;
    WINDOWPLACEMENT placement;
    CString stage;
    std::wstring pending,launchURL,lastLaunch;
    DWORD lastLaunchTick;
    bool minimized;
    enum { RefreshSurface=WM_APP+183 };
    void deliverLaunch(){
        if(!lobby || launchURL.empty())return;
        std::wstring url;url.swap(launchURL);COPYDATASTRUCT cd={ClassicProtocol::message,(DWORD)((url.size()+1)*sizeof(wchar_t)),(void*)url.c_str()};
        DWORD_PTR reply=0;if(!::SendMessageTimeoutW(lobby,WM_COPYDATA,(WPARAM)m_hWnd,(LPARAM)&cd,SMTO_ABORTIFHUNG,700,&reply)||!reply)launchURL.swap(url);
    }
    int operation;
    void resize(){
        CRect r;GetClientRect(r);if(lobby&&IsWindow(lobby))::SetWindowPos(lobby,NULL,0,0,r.Width(),r.Height(),SWP_NOZORDER|SWP_NOACTIVATE);
        if(viewport && viewport->GetSafeHwnd())viewport->MoveWindow(r);
    }
    void progress(const CString& title){
        joining=true;stage=title;if(lobby)::ShowWindow(lobby,SW_HIDE);Invalidate(FALSE);UpdateWindow();
    }
    void unload(){
        ClassicNetwork::close();respawnAt=0;
        if(viewport){if(viewport->GetSafeHwnd()){viewport->FUN_00463c30(NULL);viewport->DestroyWindow();}delete viewport;viewport=NULL;}
        world.Release();
    }
    void returnToLobby(){
        unload();joining=false;stage="";
        if(lobby && ::IsWindow(lobby)){::ShowWindow(lobby,SW_SHOW);::PostMessage(lobby,PlayerWindow::Back,0,0);::SetFocus(lobby);}
        else if(hasLobby)PostMessage(PlayerWindow::ReopenLobby);else PostMessage(WM_CLOSE);
    }
    void fullscreen(){
        if(!full){GetWindowPlacement(&placement);MONITORINFO info={sizeof(info)};
            GetMonitorInfo(MonitorFromWindow(m_hWnd,MONITOR_DEFAULTTONEAREST),&info);
            ModifyStyle(WS_OVERLAPPEDWINDOW,WS_POPUP);SetWindowPos(NULL,info.rcMonitor.left,info.rcMonitor.top,
              info.rcMonitor.right-info.rcMonitor.left,info.rcMonitor.bottom-info.rcMonitor.top,SWP_NOZORDER|SWP_FRAMECHANGED);}
        else{ModifyStyle(WS_POPUP,WS_OVERLAPPEDWINDOW);SetWindowPlacement(&placement);SetWindowPos(NULL,0,0,0,0,SWP_FRAMECHANGED|SWP_NOZORDER|SWP_NOMOVE|SWP_NOSIZE);}
        full=!full;
    }
    void load(const CString& file){
        ClassicPlaces::mountMedia();
        std::ifstream stream(file,std::ios::binary);if(!stream)throw std::runtime_error("The place file could not be opened.");
        CComObject<CWorkspace>* instance=NULL;
        if(FAILED(CComObject<CWorkspace>::CreateInstance(&instance)))throw std::runtime_error("The game engine could not start.");
        instance->AddRef();world.Attach(instance);
        {
            boost::shared_ptr<RBX::DataModel> model=world->FUN_0046edc0();
            RBX::DataModel::Lock guard(model);
            if (ClassicNetwork::active()) model->create<RBX::ScriptContext>()->setNetworkClient();
            model->ensurePlaceServices(!ClassicNetwork::active());
        }
        if(ClassicNetwork::active())ClassicNetwork::loadPlace(stream,world->FUN_0046edc0().get());
        else world->FUN_0046ef00(stream);
        CRect bounds;GetClientRect(bounds);viewport=new CEpikbloxWnd(false);
        if(!viewport->Create(NULL,"EPIKBLOX",WS_VISIBLE|WS_CHILD|WS_CLIPSIBLINGS,bounds,this,100))throw std::runtime_error("The game viewport could not open.");
        viewport->FUN_00463c30(world);boost::shared_ptr<RBX::DataModel> dm=world->FUN_0046edc0();
        startSimulation(dm);
        {RBX::DataModel::Lock lock(dm);RBX::GuiBuilder hud;hud.buildPlayerList(dm.get());}
        joining=false;viewport->ShowWindow(SW_SHOW);viewport->SetFocus();viewport->Invalidate(FALSE);viewport->UpdateWindow();
        if(ClassicNetwork::active())ClassicNetwork::started(dm.get());
    }
    LRESULT fromLobby(HWND sender,COPYDATASTRUCT* data){
        DWORD pid=0;if(!sender||!data||!IsWindow(sender))return 0;
        GetWindowThreadProcessId(sender,&pid);
        if(pid!=shellPid || ::GetParent(sender)!=m_hWnd || data->cbData<sizeof(wchar_t)||data->cbData>64000||data->cbData%2||!data->lpData)return 0;
        const wchar_t* raw=(const wchar_t*)data->lpData;size_t chars=data->cbData/sizeof(wchar_t);
        if(raw[chars-1]!=0||wcslen(raw)!=chars-1)return 0;
        switch(data->dwData){
        case PlayerWindow::Lobby:lobby=sender;joining=false;resize();::ShowWindow(lobby,SW_SHOW);if(!launchURL.empty())PostMessage(WM_APP+145);return 1;
        case PlayerWindow::Loading:if(!viewport)progress(CString(raw));return 1;
        case PlayerWindow::Online:case PlayerWindow::Local:case PlayerWindow::Terrain:case PlayerWindow::Error:case PlayerWindow::Notice:
            if(!pending.empty())return 0;pending=raw;operation=(int)data->dwData;PostMessage(PlayerWindow::Play);return 1;
        case PlayerWindow::Return:if(joining || viewport)PostMessage(PlayerWindow::Leave);return 1;
        case PlayerWindow::Fullscreen:if(full!=(*raw==L'1'))fullscreen();return 1;
        }return 0;
    }
public:
    GameFrame():viewport(NULL),shell(NULL),shellPid(0),lobby(NULL),joining(true),hasLobby(false),full(false),stage("Opening EPIKBLOX Player"),operation(0),lastLaunchTick(0),minimized(false){
        ZeroMemory(&placement,sizeof(placement));placement.length=sizeof(placement);}
    ~GameFrame(){if(lobby && ::IsWindow(lobby))::PostMessage(lobby,WM_CLOSE,0,0);if(shell)CloseHandle(shell);}
    BOOL openWindow(){
        LPCTSTR klass=AfxRegisterWndClass(CS_DBLCLKS,LoadCursor(NULL,IDC_ARROW),NULL,AfxGetApp()->LoadIcon(128));
        RECT bounds=ClassicWindow::restoreRect();
        if(!Create(klass,"EPIKBLOX Player",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,CRect(bounds),NULL,NULL,0,NULL))return FALSE;
        ::SetPropW(m_hWnd,L"Epikblox.Player.Profile",ClassicProtocol::profile());
        ClassicWindow::show(m_hWnd,AfxGetApp()->m_nCmdShow);UpdateWindow();ClassicWindow::timing("player-frame");return TRUE;
    }
    void openFile(const std::wstring& file,const CString& user,int port,const char* key,bool hosted){
        struct Imported{CString path;~Imported(){if(!path.IsEmpty())DeleteFile(path);}} imported;
        try{
            progress("Loading the place");wchar_t shortPath[MAX_PATH];DWORD length=GetShortPathNameW(file.c_str(),shortPath,MAX_PATH);
            CString source(length && length<MAX_PATH?shortPath:file.c_str());
            imported.path=ClassicPlaces::importPlace(source);if(!imported.path.IsEmpty())source=imported.path;
            if(hosted){ClassicOutfit::setSession(user);if(!ClassicNetwork::connect(port,key))throw std::runtime_error("The game server connection could not be opened.");}
            else if(!ClassicPlaces::welcome()){returnToLobby();return;}
            progress("Starting the game");load(source);
        }catch(const ClassicPlaces::TerrainPlace&){}
        catch(const std::exception& e){AfxMessageBox(e.what(),MB_ICONERROR);returnToLobby();}
    }
    BOOL openLobby(const std::vector<std::wstring>& args){
        wchar_t exe[MAX_PATH];GetModuleFileNameW(NULL,exe,MAX_PATH);PathRemoveFileSpecW(exe);
        std::wstring dir=std::wstring(exe)+L"\\Player Runtime",browser=dir+L"\\EPIKBLOX Browser.exe";
        std::wostringstream cmd;cmd<<quoted(browser)<<L" --epik-host="<<(UINT_PTR)m_hWnd;
        for(size_t i=1;i<args.size();++i)cmd<<L" "<<quoted(args[i]);std::wstring argsText=cmd.str();
        std::vector<wchar_t> buf(argsText.begin(),argsText.end());buf.push_back(0);STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={0};
        if(!CreateProcessW(browser.c_str(),&buf[0],NULL,NULL,FALSE,0,NULL,dir.c_str(),&si,&pi)){AfxMessageBox("Extract the complete Epikblox64.zip to open the Player.",MB_ICONERROR);return FALSE;}
        hasLobby=true;shell=pi.hProcess;shellPid=pi.dwProcessId;CloseHandle(pi.hThread);SetTimer(29,200,NULL);return TRUE;
    }
protected:
    virtual LRESULT WindowProc(UINT msg,WPARAM w,LPARAM l){
        if(msg==WM_APP+145){deliverLaunch();return 0;}
        if(msg==WM_COPYDATA){
            COPYDATASTRUCT* cd=(COPYDATASTRUCT*)l;
            if(cd && cd->dwData==ClassicProtocol::message){
                if(!cd->lpData || cd->cbData<2 || cd->cbData>3602 || cd->cbData%2)return 0;
                const wchar_t* data=(const wchar_t*)cd->lpData;size_t n=cd->cbData/sizeof(wchar_t);
                if(data[n-1] || wcslen(data)!=n-1 || !ClassicProtocol::valid(data))return 0;
                if(lastLaunch==data && GetTickCount()-lastLaunchTick<2000)return 1;
                lastLaunch=data;lastLaunchTick=GetTickCount();launchURL=data;
                if(viewport)returnToLobby();PostMessage(WM_APP+145);return 1;
            }
            return fromLobby((HWND)w,cd);
        }
        if(msg==PlayerWindow::Play){
            int kind=operation;operation=0;std::wstring data;data.swap(pending);
            if(kind==PlayerWindow::Notice){AfxMessageBox(CString(data.c_str()),MB_OK|MB_ICONINFORMATION);return 0;}
            if(kind==PlayerWindow::Terrain){ClassicPlaces::terrainError();return 0;}
            if(kind==PlayerWindow::Error){int choice=AfxMessageBox(CString(data.c_str()),MB_RETRYCANCEL|MB_ICONERROR);returnToLobby();if(choice==IDRETRY && lobby)::PostMessage(lobby,PlayerWindow::Retry,0,0);return 0;}
            if(viewport)return 0;
            std::wistringstream in(data);std::wstring path,user,port,key;std::getline(in,path);std::getline(in,user);std::getline(in,port);std::getline(in,key);
            openFile(path,CString(user.c_str()),_wtoi(port.c_str()),CString(key.c_str()),kind==PlayerWindow::Online);return 0;
        }
        if(msg==PlayerWindow::Leave){returnToLobby();return 0;}
        if(msg==PlayerWindow::Disconnected){
            returnToLobby();
            if(lobby && AfxMessageBox("The connection to the game server closed.",MB_RETRYCANCEL|MB_ICONERROR)==IDRETRY)
                ::PostMessage(lobby,PlayerWindow::Retry,0,0);
            return 0;
        }
        if(msg==WM_TIMER && w==29 && shell && WaitForSingleObject(shell,0)==WAIT_OBJECT_0){
            KillTimer(29);CloseHandle(shell);shell=NULL;lobby=NULL;
            if(!viewport)PostMessage(PlayerWindow::ReopenLobby);return 0;
        }
        if(msg==PlayerWindow::ReopenLobby){
            if(shell || viewport)return 0;
            if(AfxMessageBox("The Player home page closed unexpectedly. Reopen it?",MB_RETRYCANCEL|MB_ICONERROR)==IDRETRY){
                progress("Opening the Player home page");
                if(!openLobby(std::vector<std::wstring>()))PostMessage(WM_CLOSE);
            }else PostMessage(WM_CLOSE);
            return 0;
        }
        if(msg==0x02e0 && !full){ClassicWindow::dpiChanged(m_hWnd,l);resize();return 0;}
        if(msg==WM_SIZE){
            bool restored=minimized && w!=SIZE_MINIMIZED;
            minimized=w==SIZE_MINIMIZED;
            if(!minimized)resize();
            if(restored)PostMessage(RefreshSurface);
        }
        if(msg==WM_DISPLAYCHANGE || (msg==WM_POWERBROADCAST && (w==PBT_APMRESUMEAUTOMATIC || w==PBT_APMRESUMESUSPEND)))
            PostMessage(RefreshSurface);
        if(msg==RefreshSurface){
            if(!IsIconic() && viewport && viewport->GetSafeHwnd() && viewport->IsWindowVisible()){
                CRect area;viewport->GetClientRect(area);
                if(area.Width()>0 && area.Height()>0){
                    viewport->FUN_0045f670(SIZE_RESTORED,area.Width(),area.Height());
                    viewport->Invalidate(FALSE);
                }
            }else if(!IsIconic() && lobby && ::IsWindowVisible(lobby)){
                ::RedrawWindow(lobby,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN);
            }
            return 0;
        }
        if(msg==WM_SETFOCUS){if(viewport && viewport->GetSafeHwnd() && !joining)viewport->SetFocus();else if(lobby && !joining)::SetFocus(lobby);}
        if(msg==WM_MOUSEWHEEL && viewport && !joining && viewport->IsWindowVisible())return viewport->SendMessage(msg,w,l);
        if(msg==WM_KEYDOWN && w==VK_F11){fullscreen();return 0;}
        if(msg==WM_ERASEBKGND)return TRUE;
        if(msg==WM_PAINT && joining){CPaintDC dc(this);CRect r;GetClientRect(r);dc.FillSolidRect(r,RGB(36,39,45));int y=r.CenterPoint().y;
            DrawIconEx(dc.GetSafeHdc(),r.CenterPoint().x-32,y-64,AfxGetApp()->LoadIcon(128),64,64,0,NULL,DI_NORMAL);
            dc.SetBkMode(TRANSPARENT);dc.SetTextColor(RGB(240,242,246));r.top=y+17;r.bottom=y+55;
            CFont font;font.CreatePointFont(135,"Segoe UI");CFont* old=dc.SelectObject(&font);dc.DrawText(stage,r,DT_SINGLELINE|DT_CENTER|DT_VCENTER);dc.SelectObject(old);return 0;}
        if(msg==WM_CLOSE){if(lobby)::PostMessage(lobby,WM_CLOSE,0,0);unload();}
        return CFrameWnd::WindowProc(msg,w,l);
    }
};
BOOL start(CWinApp* app){
    int count=0;LPWSTR* raw=CommandLineToArgvW(GetCommandLineW(),&count);std::vector<std::wstring> args;
    if(raw){args.assign(raw,raw+count);LocalFree(raw);}std::wstring file;
    if(args.size()==2){std::wstring ext=PathFindExtensionW(args[1].c_str());if(!_wcsicmp(ext.c_str(),L".epik")||!_wcsicmp(ext.c_str(),L".rbxl")||!_wcsicmp(ext.c_str(),L".rblx"))file=args[1];}
    SetEnvironmentVariableA("EPIKBLOX_ROLE","Player");GameFrame* frame=new GameFrame();
    if(!frame->openWindow())return FALSE;app->m_pMainWnd=frame;
    char terrain[2]={0};if(GetEnvironmentVariableA("EPIKBLOX_TERRAIN_ERROR",terrain,2)){ClassicPlaces::terrainError();return TRUE;}
    if(file.empty()){if(!frame->openLobby(args)){frame->DestroyWindow();return FALSE;}}
    else{char user[34]={0},hosted[2]={0};bool online=GetEnvironmentVariableA("EPIKBLOX_PLAYER_HOSTED",hosted,sizeof(hosted))!=0;
        GetEnvironmentVariableA("EPIKBLOX_JOIN_USER",user,sizeof(user));frame->openFile(file,CString(user),0,NULL,online);}
    ep_discord_start_for_role(GetCurrentProcessId(),FALSE);return TRUE;
}
void reset(RBX::DataModel* dm) {
    if(ClassicNetwork::active()){ClassicNetwork::reset();return;}
    RBX::Network::Player* p=local(dm);if(!p||!p->getCharacter())return;
    RBX::Humanoid* h=p->getCharacter()->findFirstChildOfType<RBX::Humanoid>();if(h){h->setHealth(0);respawnAt=GetTickCount()+1800;}
}
void disconnected(RBX::DataModel* dm){
    if(playerMode() && AfxGetMainWnd())AfxGetMainWnd()->PostMessage(PlayerWindow::Disconnected);
    else leave(dm);
}
void leave(RBX::DataModel* dm) {
    if(playerMode()){if(AfxGetMainWnd())AfxGetMainWnd()->PostMessage(PlayerWindow::Leave);return;}
    respawnAt=0;
    RBX::Network::Players* service=dm->find<RBX::Network::Players>();
    if(service && service->getLocalPlayer()){RBX::Network::Player* p=service->getLocalPlayer();if(p->getCharacter())p->getCharacter()->setParent(NULL);p->setCharacter(NULL);p->setParent(NULL);}
    dm->create<RBX::RunService>()->reset();
}
void update(RBX::DataModel* dm){
    if(ClassicNetwork::active()){ClassicNetwork::update(dm);return;}
    if(respawnAt && (LONG)(GetTickCount()-respawnAt)>=0){
        respawnAt=0;RBX::DataModel::Lock guard(dm);RBX::Network::Player* p=local(dm);if(p && p->getCharacter())p->loadCharacter();
    }
}
void activateTool(RBX::DataModel* dm,bool down,int x,int y,int width,int height){if(ClassicNetwork::active())ClassicNetwork::activate(dm,down,x,y,width,height);}
bool chat(const std::string& text,bool safe){if(!ClassicNetwork::active())return false;ClassicNetwork::chat(text,safe);return true;}
static int stat(RBX::Instance* folder,const char** names,int count){
    if(!folder)return 0;for(int i=0;i<count;++i){RBX::Instance* v=folder->findFirstChildByName(names[i]);if(!v)continue;
        if(RBX::Value<int,RBX::sIntValue>* n=dynamic_cast<RBX::Value<int,RBX::sIntValue>*>(v))return n->getValue();
        if(RBX::Value<double,RBX::sDoubleValue>* n=dynamic_cast<RBX::Value<double,RBX::sDoubleValue>*>(v))return (int)n->getValue();}
    return 0;
}
void scores(RBX::DataModel* dm,std::vector<Score>& result){
    if(ClassicNetwork::active()){ClassicNetwork::scores(result);return;}
    RBX::Network::Players* players=dm->find<RBX::Network::Players>();if(!players)return;
    const char* kills[]={"KOs","KO's","Knockouts","Kills","KO"};const char* deaths[]={"Wipeouts","WOs","WO's","Deaths"};
    boost::shared_ptr<const std::vector<boost::shared_ptr<RBX::Instance> > > list=players->getPlayers();
    for(size_t i=0;i<list->size();++i){RBX::Instance* p=(*list)[i].get();RBX::Instance* stats=p->findFirstChildByName("leaderstats");
        RBX::Value<int,RBX::sIntValue>* color=dynamic_cast<RBX::Value<int,RBX::sIntValue>*>(p->findFirstChildByName("__EpikbloxNameColor"));
        result.push_back(Score(p->getName(),stat(stats,kills,5),stat(stats,deaths,4),color?color->getValue():0xe2e2e2));}
}
}
