#include "StdAfx.h"
#include "ClassicNetwork.h"
#include "ClassicOutfit.h"
#include "humanoid/Humanoid.h"
#include "network/Player.h"
#include "network/Players.h"
#include "v8datamodel/Camera.h"
#include "v8datamodel/DataModel.h"
#include "v8datamodel/PartInstance.h"
#include "v8datamodel/ModelInstance.h"
#include "v8datamodel/Workspace.h"
#include "v8datamodel/Value.h"
#include "v8datamodel/UserController.h"
#include "util/UserInputBase.h"
#include "util/ContentProvider.h"
#include <winsock2.h>
#include <map>
#include <sstream>
#include <fstream>
#include <algorithm>
namespace ClassicNetwork {
using namespace RBX;
struct Remote{
    boost::shared_ptr<ModelInstance> model;
    std::vector<PartInstance*> parts;
    std::vector<G3D::CoordinateFrame> offsets;
};
struct Block{
    boost::shared_ptr<PartInstance> part;
    G3D::CoordinateFrame initial;G3D::Vector3 size;BrickColor color;float alpha;bool collides;
    Block():alpha(0),collides(false){}
};
static SOCKET peer=INVALID_SOCKET;
static bool failed=false,indexed=false;
static std::string received,sending;
static std::vector<ClassicGame::Score> roster,pendingRoster;
static std::map<std::string,Remote> others;
static std::map<int,Block> blocks;
static DWORD lastInput;
static int slot=0;
static std::vector<std::string> chatLines;
static std::string encode(const std::string& s){static const char* alphabet="0123456789abcdef";std::string out;for(size_t i=0;i<s.size();++i){unsigned char ch=s[i];out+=alphabet[ch>>4];out+=alphabet[ch&15];}return out;}
static std::string decode(const std::string& s){if(s.size()%2 || s.find_first_not_of("0123456789abcdef")!=std::string::npos)return "";std::string v;for(size_t i=0;i<s.size();i+=2)v+=(char)strtol(s.substr(i,2).c_str(),NULL,16);return v;}
static void sendLine(const std::string& value){if(peer!=INVALID_SOCKET && sending.size()<32768)sending+=value+"\n";}
bool active(){return peer!=INVALID_SOCKET;}
void started(){sendLine("READY");}
bool connect(){
    char port[10]={0},key[80]={0};GetEnvironmentVariableA("EPIKBLOX_SESSION_PORT",port,sizeof(port));GetEnvironmentVariableA("EPIKBLOX_SESSION_KEY",key,sizeof(key));
    int n=atoi(port);if(n<1||n>65535||strlen(key)!=64||strspn(key,"0123456789abcdef")!=64)return false;
    WSADATA ws;if(WSAStartup(MAKEWORD(2,2),&ws))return false;
    peer=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);sockaddr_in address={0};address.sin_family=AF_INET;address.sin_port=htons((u_short)n);address.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
    if(peer==INVALID_SOCKET || ::connect(peer,(sockaddr*)&address,sizeof(address))){if(peer!=INVALID_SOCKET)closesocket(peer);peer=INVALID_SOCKET;WSACleanup();return false;}
    std::string greeting=std::string("HELLO ")+key+"\n";
    size_t pos=0;while(pos<greeting.size()){int wrote=send(peer,greeting.data()+pos,(int)(greeting.size()-pos),0);if(wrote<=0){close();return false;}pos+=wrote;}
    SecureZeroMemory(&greeting[0],greeting.size());SecureZeroMemory(key,sizeof(key));u_long nonblock=1;ioctlsocket(peer,FIONBIO,&nonblock);
    SetEnvironmentVariableA("EPIKBLOX_SESSION_KEY",NULL);return true;
}
void close(){
    if(peer!=INVALID_SOCKET){closesocket(peer);peer=INVALID_SOCKET;WSACleanup();}
    received.clear();sending.clear();roster.clear();pendingRoster.clear();others.clear();blocks.clear();chatLines.clear();indexed=failed=false;
}
void scores(std::vector<ClassicGame::Score>& result){result=roster;}
const std::vector<std::string>& messages(){return chatLines;}
void reset(){sendLine("RESET");}
void equip(int value){slot=slot==value?0:value;std::ostringstream s;s<<"EQUIP "<<slot;sendLine(s.str());}
void chat(const std::string& text,bool safe){if(!text.empty() && text.size()<=240)sendLine(std::string(safe?"SAFE ":"CHAT ")+encode(text));}
void activate(DataModel* m,bool down){if(!down||!slot)return;const G3D::CoordinateFrame& cam=m->getWorkspace()->getCamera()->getCameraCoordinateFrame();G3D::Vector3 v=cam.lookVector(),p=cam.translation;
    std::ostringstream s;s<<"USE "<<slot<<" "<<v.x<<" "<<v.y<<" "<<v.z<<" "<<p.x<<" "<<p.y<<" "<<p.z;sendLine(s.str());}
static bool vector(std::istream& in,G3D::Vector3& p){return !!(in>>p.x>>p.y>>p.z)&&fabs(p.x)<100000 && fabs(p.y)<100000 && fabs(p.z)<100000;}
static G3D::Matrix3 rotation(float x,float y,float z,float w){return G3D::Matrix3(1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y));}
static void walk(Instance* parent,std::vector<PartInstance*>& parts){for(size_t i=0;i<parent->numChildren();++i){Instance* item=parent->getChild(i);if(PartInstance* part=dynamic_cast<PartInstance*>(item))parts.push_back(part);walk(item,parts);}}
static void indexBlocks(Workspace* w){
    std::vector<PartInstance*> parts;walk(w,parts);
    for(size_t i=0;i<parts.size();++i){PartInstance* p=parts[i];Value<int,sIntValue>* id=dynamic_cast<Value<int,sIntValue>*>(p->findFirstChildByName("__EpikbloxNetId"));if(!id)continue;
        Block& b=blocks[id->getValue()];b.part=shared_from(p);b.initial=p->getCoordinateFrame();b.size=p->getPartSizeXml();b.color=p->getColor();b.alpha=p->getTransparencyUi();b.collides=p->getCanCollide();}
    indexed=true;
}
static void poseRemote(Workspace* w,Remote& r,const std::string& name,const G3D::CoordinateFrame& frame,bool dead){
    if(!r.model){
        std::vector<boost::shared_ptr<Instance> > objects;CString file=ClassicOutfit::cachedPath(name.c_str());
        try{if(!file.IsEmpty())ContentProvider::singleton().load(ContentId::fromFile((LPCTSTR)file),objects);}catch(...){objects.clear();}
        if(objects.empty())ContentProvider::singleton().load(ContentId::fromAssets("fonts/character.rbxm"),objects);
        if(objects.empty())return;r.model=boost::shared_dynamic_cast<ModelInstance>(objects[0]);if(!r.model)return;
        r.model->setName(name);PartInstance* torso=dynamic_cast<PartInstance*>(r.model->findFirstChildByName("Torso"));if(!torso){r.model.reset();return;}
        G3D::CoordinateFrame origin=torso->getCoordinateFrame();walk(r.model.get(),r.parts);
        for(size_t i=0;i<r.parts.size();++i){r.offsets.push_back(origin.toObjectSpace(r.parts[i]->getCoordinateFrame()));r.parts[i]->setAnchored(true);r.parts[i]->setCanCollide(false);}
    }
    if(dead){r.model->setParent(NULL);return;}
    for(size_t i=0;i<r.parts.size();++i)r.parts[i]->setCoordinateFrame(frame*r.offsets[i]);
    if(!r.model->getParent())r.model->setParent(w);
}
static void consume(DataModel* dm,Network::Player* local,const std::string& text){
    std::istringstream in(text);std::string op;in>>op;
    if(op=="ROSTER"){pendingRoster.clear();return;}if(op=="END"){roster.swap(pendingRoster);return;}
    if(op=="ROW"){std::string name;int ko,wo;if(in>>name>>ko>>wo && pendingRoster.size()<64)pendingRoster.push_back(ClassicGame::Score(decode(name),ko,wo));return;}
    if(op=="CHAT"){std::string n,t;in>>n>>t;chatLines.push_back(decode(n)+": "+decode(t));if(chatLines.size()>20)chatLines.erase(chatLines.begin());return;}
    if(op=="FAIL"){failed=true;return;}
    if(op=="DROP"){std::string id;in>>id;std::map<std::string,Remote>::iterator it=others.find(id);if(it!=others.end()){if(it->second.model)it->second.model->setParent(NULL);others.erase(it);}return;}
    if(op=="OTHER"){std::string id,name;G3D::Vector3 p;float x,y,z,w;int dead;if(!(in>>id>>name)||!vector(in,p)||!(in>>x>>y>>z>>w>>dead)||others.size()>64)return;poseRemote(dm->getWorkspace(),others[id],decode(name),G3D::CoordinateFrame(rotation(x,y,z,w),p),dead!=0);return;}
    if(op=="SELF"){G3D::Vector3 p;float health;int dead,force;if(!vector(in,p)||!(in>>health>>dead>>force)||!local->getCharacter())return;
        Humanoid* h=local->getCharacter()->findFirstChildOfType<Humanoid>();if(!h)return;
        if(!dead && h->getHealth()<=0){local->loadCharacter();h=local->getCharacter()->findFirstChildOfType<Humanoid>();force=1;}
        if(!h)return;h->setHealth(dead?0:health);
        PartInstance* torso=h->getTorso();if(!dead && torso){G3D::CoordinateFrame cf=torso->getCoordinateFrame();if(force || (cf.translation-p).length()>7){cf.translation=p;torso->setCoordinateFrame(cf);torso->setLinearVelocity(G3D::Vector3::zero());}}return;}
    if(op=="WORLDRESET"){for(std::map<int,Block>::iterator i=blocks.begin();i!=blocks.end();++i){Block& b=i->second;b.part->setCoordinateFrame(b.initial);b.part->setTransparency(b.alpha);b.part->setCanCollide(b.collides);}return;}
    if(op=="PART"){int id,gone,brick,solid;G3D::Vector3 p,size;float x,y,z,w,alpha;if(!(in>>id>>gone)||id<0||id>50000||!vector(in,p)||!(in>>x>>y>>z>>w)||!vector(in,size)||!(in>>brick>>alpha>>solid))return;
        Block& b=blocks[id];if(!b.part){if(gone){blocks.erase(id);return;} b.part=Creatable<Instance>::create<PartInstance>();b.part->setName("Part");b.part->setAnchored(true);b.part->setParent(dm->getWorkspace());b.initial=G3D::CoordinateFrame(rotation(x,y,z,w),p);b.alpha=1;b.collides=false;}
        b.part->setTransparency(gone?1.f:1-alpha);b.part->setCanCollide(!gone && solid!=0);
        if(!gone){b.part->setPartSizeXml(size);b.part->setCoordinateFrame(G3D::CoordinateFrame(rotation(x,y,z,w),p));b.part->setColor(BrickColor(brick));}return;}
}
void update(DataModel* dm){
    if(!active())return;
    Network::Player* p=Network::Players::findLocalPlayer(dm);if(!p)return;
    {
        DataModel::Lock guard(dm);if(!indexed)indexBlocks(dm->getWorkspace());
        char buffer[16384];int n;
        for(int i=0;i<16;++i){n=recv(peer,buffer,sizeof(buffer),0);if(n>0)received.append(buffer,n);else{if(n==0||WSAGetLastError()!=WSAEWOULDBLOCK)failed=true;break;}}
        size_t end;int handled=0;while((end=received.find('\n'))!=std::string::npos && handled++<1500){consume(dm,p,received.substr(0,end));received.erase(0,end+1);}
        if(received.size()>4*1024*1024)failed=true;
        if(GetTickCount()-lastInput>=30 && p->getCharacter()){
            Humanoid* h=p->getCharacter()->findFirstChildOfType<Humanoid>();ControllerService* c=dm->find<ControllerService>();
            if(h){G3D::Vector3 v=h->getWalkDirection();bool jump=c && c->getHardwareDevice() && c->getHardwareDevice()->keyDown(SDLK_SPACE);
                std::ostringstream out;out<<"INPUT "<<v.x<<" "<<v.z<<" "<<(jump?1:0);sendLine(out.str());}lastInput=GetTickCount();}
        if(!sending.empty()){int written=send(peer,sending.data(),(int)sending.size(),0);if(written>0)sending.erase(0,written);else if(WSAGetLastError()!=WSAEWOULDBLOCK)failed=true;}
    }
    if(failed){close();if(AfxGetMainWnd())AfxGetMainWnd()->PostMessage(WM_CLOSE);}
}
}
