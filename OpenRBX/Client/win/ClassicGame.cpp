#include "StdAfx.h"
#include "ClassicGame.h"
#include "ClassicNetwork.h"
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
#include "v8datamodel/Value.h"
#include <fstream>
#include <shellapi.h>
#include <shlwapi.h>

namespace ClassicGame {
static DWORD respawnAt;
static RBX::Network::Player* local(RBX::DataModel* dm){RBX::Network::Players* players=dm->find<RBX::Network::Players>();return players?players->getLocalPlayer():NULL;}
bool playerMode()
{
    static int mode=-1;
    if(mode<0){wchar_t exe[MAX_PATH];GetModuleFileNameW(NULL,exe,MAX_PATH);mode=!_wcsicmp(PathFindFileNameW(exe),L"EPIKBLOX Player.exe");}
    return mode!=0;
}
class GameFrame:public CFrameWnd {
    CEpikbloxWnd viewport;
    CStatic loading;
    CComPtr<CComObject<CWorkspace> > world;
public:
    GameFrame():viewport(false){}
    BOOL openWindow(){
        LPCTSTR klass=AfxRegisterWndClass(CS_DBLCLKS,LoadCursor(NULL,IDC_ARROW),(HBRUSH)(COLOR_WINDOW+1),AfxGetApp()->LoadIcon(128));
        STARTUPINFO si={sizeof(si)};GetStartupInfo(&si);int x=(si.dwFlags&STARTF_USEPOSITION)?(int)si.dwX:70,y=(si.dwFlags&STARTF_USEPOSITION)?(int)si.dwY:60;
        if(!Create(klass,"EPIKBLOX Player",WS_OVERLAPPEDWINDOW,CRect(x,y,x+1040,y+680),NULL,NULL,0,NULL))return FALSE;
        CRect bounds;GetClientRect(bounds);loading.Create("Loading game...",WS_CHILD|WS_VISIBLE|SS_CENTER|SS_CENTERIMAGE,bounds,this);
        ShowWindow(AfxGetApp()->m_nCmdShow);UpdateWindow();return TRUE;
    }
    void load(LPCTSTR file) {
        std::ifstream stream(file,std::ios::binary);
        if(!stream)throw std::runtime_error("The place file could not be opened.");
        CComObject<CWorkspace>* instance=NULL;
        if(FAILED(CComObject<CWorkspace>::CreateInstance(&instance)))throw std::runtime_error("The game engine could not start.");
        instance->AddRef();world.Attach(instance);world->FUN_0046ef00(stream);
        CRect bounds;GetClientRect(bounds);
        if(!viewport.Create(NULL,"EPIKBLOX",WS_VISIBLE|WS_CHILD|WS_CLIPSIBLINGS,bounds,this,100))throw std::runtime_error("The game viewport could not open.");
        loading.DestroyWindow();viewport.FUN_00463c30(world);
        boost::shared_ptr<RBX::DataModel> dm=world->FUN_0046edc0();
        RBX::Security::Impersonator identity(RBX::Security::LocalGUI);
        RBX::DataModel::Lock lock(dm);
        RBX::Network::Players* players=dm->create<RBX::Network::Players>();
        players->createLocalPlayer(0);players->getLocalPlayer()->loadCharacter();
        dm->create<RBX::RunService>()->run();
        viewport.SetFocus();
        if(ClassicNetwork::active())ClassicNetwork::started();
    }
protected:
    virtual LRESULT WindowProc(UINT msg,WPARAM w,LPARAM l){
        if(msg==WM_SIZE && viewport.GetSafeHwnd() && w!=SIZE_MINIMIZED)viewport.MoveWindow(0,0,LOWORD(l),HIWORD(l));
        if(msg==WM_SETFOCUS && viewport.GetSafeHwnd())viewport.SetFocus();
        if(msg==WM_CLOSE){ClassicNetwork::close();if(viewport.GetSafeHwnd())viewport.FUN_00463c30(NULL);}
        return CFrameWnd::WindowProc(msg,w,l);
    }
};
static std::wstring quoted(const std::wstring& value){
    std::wstring out=L"\"";unsigned slash=0;
    for(size_t i=0;i<value.size();++i){if(value[i]==L'\\'){++slash;continue;}out.append(value[i]==L'"'?2*slash+1:slash,L'\\');slash=0;out+=value[i];}
    out.append(2*slash,L'\\');return out+L"\"";
}
static BOOL browser(const std::vector<std::wstring>& args){
    wchar_t exe[MAX_PATH];GetModuleFileNameW(NULL,exe,MAX_PATH);PathRemoveFileSpecW(exe);
    std::wstring directory=std::wstring(exe)+L"\\Player Runtime",shell=directory+L"\\EPIKBLOX Browser.exe",cmd=quoted(shell);
    for(size_t i=1;i<args.size();++i)cmd+=L" "+quoted(args[i]);
    std::vector<wchar_t> buffer(cmd.begin(),cmd.end());buffer.push_back(0);
    STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={0};
    if(!CreateProcessW(shell.c_str(),&buffer[0],NULL,NULL,FALSE,0,NULL,directory.c_str(),&si,&pi)){
        AfxMessageBox("Extract the complete Epikblox64.zip to open the Player.",MB_ICONERROR);return FALSE;
    }
    CloseHandle(pi.hThread);CloseHandle(pi.hProcess);return FALSE;
}
extern "C" void ep_discord_start_for_role(DWORD,BOOL);
BOOL start(CWinApp* app){
    int count=0;LPWSTR* raw=CommandLineToArgvW(GetCommandLineW(),&count);
    std::vector<std::wstring> args;if(raw){args.assign(raw,raw+count);LocalFree(raw);}
    std::wstring file;
    if(args.size()==2){
        std::wstring ext=PathFindExtensionW(args[1].c_str());
        if(!_wcsicmp(ext.c_str(),L".epik")||!_wcsicmp(ext.c_str(),L".rbxl")||!_wcsicmp(ext.c_str(),L".rblx"))file=args[1];
    }
    if(file.empty())return browser(args);
    SetEnvironmentVariableA("EPIKBLOX_ROLE","Player");
    char terrain[2]={0};if(GetEnvironmentVariableA("EPIKBLOX_TERRAIN_ERROR",terrain,2)){ClassicPlaces::terrainError();return TRUE;}
    wchar_t shortPath[MAX_PATH];DWORD length=GetShortPathNameW(file.c_str(),shortPath,MAX_PATH);
    CString source(length && length<MAX_PATH?shortPath:file.c_str());
    struct Imported{CString path;~Imported(){if(!path.IsEmpty())DeleteFile(path);}} imported;
    try{imported.path=ClassicPlaces::importPlace(source);if(!imported.path.IsEmpty())source=imported.path;}
    catch(const ClassicPlaces::TerrainPlace&){return TRUE;}
    catch(const std::exception& e){AfxMessageBox(e.what(),MB_ICONERROR);return FALSE;}
    GameFrame* frame=new GameFrame();
    if(!frame->openWindow())return FALSE;
    app->m_pMainWnd=frame;
    char user[34]={0},hosted[2]={0};bool inLobby=GetEnvironmentVariableA("EPIKBLOX_PLAYER_HOSTED",hosted,sizeof(hosted))!=0;
    if(inLobby){GetEnvironmentVariableA("EPIKBLOX_JOIN_USER",user,sizeof(user));ClassicOutfit::setSession(user);}
    else if(!ClassicPlaces::welcome()){frame->DestroyWindow();return FALSE;}
    try{
        if(inLobby && !ClassicNetwork::connect())throw std::runtime_error("The game server connection could not be opened.");
        frame->load(source);
        if(!inLobby)ep_discord_start_for_role(GetCurrentProcessId(),FALSE);
        frame->UpdateWindow();return TRUE;
    }catch(const ClassicPlaces::TerrainPlace&){return TRUE;}
    catch(const std::exception& e){AfxMessageBox(e.what(),MB_ICONERROR);frame->DestroyWindow();return FALSE;}
}
void reset(RBX::DataModel* dm) {
    if(ClassicNetwork::active()){ClassicNetwork::reset();return;}
    RBX::Network::Player* p=local(dm);if(!p||!p->getCharacter())return;
    RBX::Humanoid* h=p->getCharacter()->findFirstChildOfType<RBX::Humanoid>();if(h){h->setHealth(0);respawnAt=GetTickCount()+1800;}
}
void leave(RBX::DataModel* dm) {
    if(playerMode()){if(AfxGetMainWnd())AfxGetMainWnd()->PostMessage(WM_CLOSE);return;}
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
void equip(int slot){if(ClassicNetwork::active())ClassicNetwork::equip(slot);}
void activateTool(RBX::DataModel* dm,bool down){if(ClassicNetwork::active())ClassicNetwork::activate(dm,down);}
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
        result.push_back(Score(p->getName(),stat(stats,kills,5),stat(stats,deaths,4)));}
}
}
