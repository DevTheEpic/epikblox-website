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
#include "v8datamodel/Explosion.h"
#include "v8datamodel/Tool.h"
#include <G3D/Ray.h>
#include "util/Sound.h"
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
    G3D::CoordinateFrame start,goal;
    DWORD receivedAt;
    bool visible;
    Remote():receivedAt(0),visible(false){}
};
struct Block{
    boost::shared_ptr<PartInstance> part;
    G3D::CoordinateFrame initial;G3D::Vector3 size;BrickColor color;float alpha;bool collides;
    Block():size(G3D::Vector3::zero()),alpha(0),collides(false){}
};
static SOCKET peer=INVALID_SOCKET;
static bool failed=false,indexed=false;
static std::string received,sending;
static std::vector<ClassicGame::Score> roster,pendingRoster;
static std::map<std::string,Remote> others;
static std::map<int,Block> blocks;
static DWORD lastInput;
static int slot=0;
static std::string authoredTool;
static std::vector<ChatLine> chatLines;
static std::map<std::string,boost::shared_ptr<Network::Player> > identities;
struct Shot {boost::shared_ptr<PartInstance> part;G3D::Vector3 position,velocity;DWORD at;};
static std::map<std::string,Shot> shots;
struct Audio {boost::shared_ptr<Soundscape::SoundChannel> sound;DWORD at;};
static std::vector<Audio> audio;
static void effectSound(Instance* parent,const char* asset){
    if(!parent || audio.size()>=40)return;
    Audio a;a.at=GetTickCount();a.sound=Creatable<Instance>::create<Soundscape::SoundChannel>();
    a.sound->setSoundId(Soundscape::SoundId(ContentId::fromAssets(std::string("sounds/")+asset)));a.sound->setVolume(.8f);a.sound->setParent(parent);a.sound->play();audio.push_back(a);
}
static bool jumpHeld=false,jumpQueued=false;
static DWORD jumpAt=0,jumpRequested=0;static float jumpOrigin=0;
struct VerticalState {
    bool live,grounded;float feet,velocity;DWORD at,groundSince,tick;
    VerticalState():live(false),grounded(false),feet(0),velocity(0),at(0),groundSince(0),tick(0){}
};
static VerticalState vertical;
static unsigned chatSerial=0;
static float torsoHeight(Humanoid* h) {
    PartInstance* leg=h->getLeftLeg()?h->getLeftLeg():h->getRightLeg();
    return h->getTorso()->getPartSizeXml().y*.5f+(leg?leg->getPartSizeXml().y:2.f);
}
static void colorPlayer(Network::Player* player,int rgb) {
    typedef Value<int,sIntValue> Number;
    Number* color=dynamic_cast<Number*>(player->findFirstChildByName("__EpikbloxNameColor"));
    if(!color){boost::shared_ptr<Number> n=Creatable<Instance>::create<Number>();n->setName("__EpikbloxNameColor");Number::desc_Value.setValue(n.get(),rgb);n->setParent(player);return;}
    if(color->getValue()!=rgb)Number::desc_Value.setValue(color,rgb);
}

static std::string encode(const std::string& s){static const char* alphabet="0123456789abcdef";std::string out;for(size_t i=0;i<s.size();++i){unsigned char ch=s[i];out+=alphabet[ch>>4];out+=alphabet[ch&15];}return out;}
static std::string decode(const std::string& s){if(s.size()%2 || s.find_first_not_of("0123456789abcdef")!=std::string::npos)return "";std::string v;for(size_t i=0;i<s.size();i+=2)v+=(char)strtol(s.substr(i,2).c_str(),NULL,16);return v;}
static void sendLine(const std::string& value){if(peer!=INVALID_SOCKET && sending.size()<32768)sending+=value+"\n";}
bool active(){return peer!=INVALID_SOCKET;}
void started(){sendLine("READY");}
bool connect(int givenPort,const char* givenKey){
    char port[10]={0},key[80]={0};GetEnvironmentVariableA("EPIKBLOX_SESSION_PORT",port,sizeof(port));GetEnvironmentVariableA("EPIKBLOX_SESSION_KEY",key,sizeof(key));
    if(givenKey && strlen(givenKey)==64)strcpy_s(key,sizeof(key),givenKey);
    int n=givenPort?givenPort:atoi(port);if(n<1||n>65535||strlen(key)!=64||strspn(key,"0123456789abcdef")!=64)return false;
    WSADATA ws;if(WSAStartup(MAKEWORD(2,2),&ws))return false;
    peer=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);sockaddr_in address={0};address.sin_family=AF_INET;address.sin_port=htons((u_short)n);address.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
    if(peer==INVALID_SOCKET || ::connect(peer,(sockaddr*)&address,sizeof(address))){if(peer!=INVALID_SOCKET)closesocket(peer);peer=INVALID_SOCKET;WSACleanup();return false;}
    BOOL on=TRUE;setsockopt(peer,IPPROTO_TCP,TCP_NODELAY,(const char*)&on,sizeof(on));
    std::string greeting=std::string("HELLO ")+key+"\n";
    size_t pos=0;while(pos<greeting.size()){int wrote=send(peer,greeting.data()+pos,(int)(greeting.size()-pos),0);if(wrote<=0){close();return false;}pos+=wrote;}
    SecureZeroMemory(&greeting[0],greeting.size());SecureZeroMemory(key,sizeof(key));u_long nonblock=1;ioctlsocket(peer,FIONBIO,&nonblock);
    SetEnvironmentVariableA("EPIKBLOX_SESSION_KEY",NULL);return true;
}
void close(){
    if(peer!=INVALID_SOCKET){
        if(!failed){
            sending+="LEAVING\n";
            DWORD start=GetTickCount();char discard[8192];bool endSent=false;
            while(GetTickCount()-start<250){
                fd_set reads,writes;FD_ZERO(&reads);FD_ZERO(&writes);FD_SET(peer,&reads);
                if(!sending.empty())FD_SET(peer,&writes);
                timeval timeout={0,10000};
                if(select(0,&reads,&writes,NULL,&timeout)==SOCKET_ERROR)break;
                if(FD_ISSET(peer,&writes)){
                    int n=send(peer,sending.data(),(int)sending.size(),0);
                    if(n<=0)break;
                    sending.erase(0,n);
                }
                if(sending.empty() && !endSent){shutdown(peer,SD_SEND);endSent=true;}
                if(FD_ISSET(peer,&reads) && recv(peer,discard,sizeof(discard),0)<=0)break;
            }
        }
        closesocket(peer);peer=INVALID_SOCKET;WSACleanup();
    }
    received.clear();sending.clear();roster.clear();pendingRoster.clear();others.clear();blocks.clear();chatLines.clear();identities.clear();shots.clear();audio.clear();slot=0;authoredTool.clear();jumpHeld=jumpQueued=false;jumpAt=jumpRequested=0;vertical=VerticalState();chatSerial=0;lastInput=0;indexed=failed=false;
}
void scores(std::vector<ClassicGame::Score>& result){result=roster;}
const std::vector<ChatLine>& messages(){return chatLines;}
void reset(){sendLine("RESET");}
void jump(DataModel* dm){
    if(!active())return;
    Network::Player* p=Network::Players::findLocalPlayer(dm);
    Humanoid* h=p && p->getCharacter()?p->getCharacter()->findFirstChildOfType<Humanoid>():NULL;
    if(!h || !h->getTorso() || h->getHealth()<=0)return;
    jumpQueued=true;jumpAt=jumpRequested=GetTickCount();jumpOrigin=h->getTorso()->getCoordinateFrame().translation.y;
    h->setJump(true);
}
static void equipped(Network::Player* player){
    const char* names[]={"Rocket Launcher","Sword","Slingshot","Superball","Time Bomb","Paintball","Trowel","Hammer","Grab","Clone","", "Cola"};
    Tool* tool=player && player->getCharacter()?player->getCharacter()->findFirstChildOfType<Tool>():NULL;
    typedef Value<std::string,sStringValue> ToolId;
    ToolId* tag=tool?dynamic_cast<ToolId*>(tool->findFirstChildByName("__EpikbloxToolId")):NULL;
    const std::string selected=tag?tag->getValue():"";
    if(selected!=authoredTool){authoredTool=selected;sendLine(std::string("AUTHORED equip ")+(selected.empty()?"-":selected));}
    int next=0;if(tool && !tag)for(int i=0;i<12;++i)if(tool->getName()==names[i]){next=i+1;break;}
    if(next!=slot){slot=next;std::ostringstream line;line<<"EQUIP "<<slot;sendLine(line.str());}
}
void chat(const std::string& text,bool safe){if(!text.empty() && text.size()<=240)sendLine(std::string(safe?"SAFE ":"CHAT ")+encode(text));}
void activate(DataModel* m,bool down,int x,int y,int width,int height){
    if(m->cursorOverGui() || width<=0 || height<=0)return;
    equipped(Network::Players::findLocalPlayer(m));
    if(!authoredTool.empty()){sendLine(std::string("AUTHORED ")+(down?"down ":"up ")+authoredTool);return;}
    if(!down || !slot)return;
    G3D::Ray aim=m->getWorkspace()->getGCamera().worldRay((float)x,(float)y,G3D::Rect2D::xywh(0,0,(float)width,(float)height));
    G3D::Vector3 v=aim.direction.direction(),p=aim.origin;
    std::ostringstream s;s<<"USE "<<slot<<" "<<v.x<<" "<<v.y<<" "<<v.z<<" "<<p.x<<" "<<p.y<<" "<<p.z;sendLine(s.str());
}
static bool vector(std::istream& in,G3D::Vector3& p){return !!(in>>p.x>>p.y>>p.z)&&fabs(p.x)<100000 && fabs(p.y)<100000 && fabs(p.z)<100000;}
static G3D::Matrix3 rotation(float x,float y,float z,float w){return G3D::Matrix3(1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y));}
static void walk(Instance* parent,std::vector<PartInstance*>& parts){for(size_t i=0;i<parent->numChildren();++i){Instance* item=parent->getChild(i);if(PartInstance* part=dynamic_cast<PartInstance*>(item))parts.push_back(part);walk(item,parts);}}
static void indexBlocks(Workspace* w){
    std::vector<PartInstance*> parts;walk(w,parts);
    for(size_t i=0;i<parts.size();++i){PartInstance* p=parts[i];Value<int,sIntValue>* id=dynamic_cast<Value<int,sIntValue>*>(p->findFirstChildByName("__EpikbloxNetId"));if(!id)continue;
        Block& b=blocks[id->getValue()];b.part=shared_from(p);b.initial=p->getCoordinateFrame();b.size=p->getPartSizeXml();b.color=p->getColor();b.alpha=p->getTransparencyUi();b.collides=p->getCanCollide();}
    indexed=true;
}
static void poseRemote(Workspace* w,Remote& r,const std::string& name,const G3D::CoordinateFrame& frame,bool dead,bool discontinuity){
    if(!r.model){
        std::vector<boost::shared_ptr<Instance> > objects;CString file=ClassicOutfit::cachedPath(name.c_str());
        try{if(!file.IsEmpty())ContentProvider::singleton().load(ContentId::fromFile((LPCTSTR)file),objects);}catch(...){objects.clear();}
        if(objects.empty())ContentProvider::singleton().load(ContentId::fromAssets("fonts/character.rbxm"),objects);
        if(objects.empty())return;r.model=boost::shared_dynamic_cast<ModelInstance>(objects[0]);if(!r.model)return;
        r.model->setName(name);PartInstance* torso=dynamic_cast<PartInstance*>(r.model->findFirstChildByName("Torso"));if(!torso){r.model.reset();return;}
        G3D::CoordinateFrame origin=torso->getCoordinateFrame();walk(r.model.get(),r.parts);
        for(size_t i=0;i<r.parts.size();++i){r.offsets.push_back(origin.toObjectSpace(r.parts[i]->getCoordinateFrame()));r.parts[i]->setAnchored(true);r.parts[i]->setCanCollide(false);}
    }
    if(dead){r.model->setParent(NULL);r.visible=false;return;}
    DWORD now=GetTickCount();G3D::CoordinateFrame goal=frame;
    goal.translation.y+=3.f;
    float t=std::min(1.f,(now-r.receivedAt)/50.f);
    r.start=r.visible && !discontinuity && (goal.translation-r.goal.translation).length()<24 ? r.start.lerp(r.goal,t) : goal;
    r.goal=goal;r.receivedAt=now;r.visible=true;
    if(!r.model->getParent()){
        for(size_t i=0;i<r.parts.size();++i)r.parts[i]->setCoordinateFrame(r.start*r.offsets[i]);
        r.model->setParent(w);
    }
}
static void consume(DataModel* dm,Network::Player* local,const std::string& text){
    std::istringstream in(text);std::string op;in>>op;
    if(op=="ROSTER"){pendingRoster.clear();return;}if(op=="END"){roster.swap(pendingRoster);
        std::map<std::string,boost::shared_ptr<Network::Player> >::iterator it=identities.begin();
        while(it!=identities.end()){bool present=false;for(size_t n=0;n<roster.size();++n)if(roster[n].name==it->first){present=true;break;}
            if(present)++it;else{it->second->setParent(NULL);identities.erase(it++);}}return;}
    if(op=="ROW"){std::string name;int ko,wo;int rgb=0xe2e2e2;if(!(in>>name>>ko>>wo)||pendingRoster.size()>=64)return;in>>rgb;name=decode(name);pendingRoster.push_back(ClassicGame::Score(name,ko,wo,rgb));
        if(name==local->getName())colorPlayer(local,rgb);
        else if(!name.empty()){boost::shared_ptr<Network::Player>& who=identities[name];if(!who){who=Creatable<Instance>::create<Network::Player>();who->setName(name);colorPlayer(who.get(),rgb);who->setParent(dm->create<Network::Players>());}else colorPlayer(who.get(),rgb);}
        return;}
    if(op=="CHAT"){std::string n,t;int rgb=0xe2e2e2;if(!(in>>n>>t))return;in>>rgb;chatLines.push_back(ChatLine(++chatSerial,decode(n),decode(t),rgb));if(chatLines.size()>128)chatLines.erase(chatLines.begin());return;}
    if(op=="FAIL"){failed=true;return;}
    if(op=="DROP" || op=="OUTFIT"){std::string id;in>>id;std::map<std::string,Remote>::iterator it=others.find(id);if(it!=others.end()){if(it->second.model)it->second.model->setParent(NULL);others.erase(it);}return;}
    if(op=="OTHER"){std::string id,name;G3D::Vector3 p;float x,y,z,w;int dead;if(!(in>>id>>name)||!vector(in,p)||!(in>>x>>y>>z>>w>>dead)||others.size()>64)return;int changed=0;in>>changed;poseRemote(dm->getWorkspace(),others[id],decode(name),G3D::CoordinateFrame(rotation(x,y,z,w),p),dead!=0,changed!=0);return;}
    if(op=="SELF"){G3D::Vector3 p;float health;int dead,force;if(!vector(in,p)||!(in>>health>>dead>>force)||!local->getCharacter())return;
        Humanoid* h=local->getCharacter()->findFirstChildOfType<Humanoid>();if(!h)return;
        if(!dead && h->getHealth()<=0){local->loadCharacter();h=local->getCharacter()->findFirstChildOfType<Humanoid>();force=1;}
        if(!h)return;h->setHealth(dead?0:health);
        float vy=0;int ground=0;bool measured=!!(in>>vy>>ground);DWORD now=GetTickCount();
        if(ground && (!vertical.live||!vertical.grounded||force))vertical.groundSince=now;
        vertical.live=measured && !dead;vertical.grounded=ground!=0;vertical.feet=p.y;vertical.velocity=vy;vertical.at=now;
        if(!ground || force)jumpRequested=0;
        PartInstance* torso=h->getTorso();
        if(!dead && torso && force){p.y+=torsoHeight(h);G3D::CoordinateFrame cf=torso->getCoordinateFrame();cf.translation=p;
            torso->setCoordinateFrame(cf);torso->setLinearVelocity(G3D::Vector3::zero());torso->setRotationalVelocity(G3D::Vector3::zero());}
        return;}
    if(op=="JUMP"){
        float vy;if(!(in>>vy)||!jumpAt || GetTickCount()-jumpAt>350 || !local->getCharacter())return;
        jumpAt=0;Humanoid* h=local->getCharacter()->findFirstChildOfType<Humanoid>();PartInstance* torso=h?h->getTorso():NULL;
        if(torso && h->getHealth()>0 && fabs(torso->getCoordinateFrame().translation.y-jumpOrigin)<.45f && vy>6){
            G3D::Vector3 velocity=torso->getLinearVelocity();
            if(velocity.y<3){velocity.y=std::min(50.f,vy);torso->setLinearVelocity(velocity);}}
        return;}
    if(op=="ADJUST" || op=="LAUNCH"){
        G3D::Vector3 delta;if(!vector(in,delta)||!local->getCharacter())return;
        Humanoid* h=local->getCharacter()->findFirstChildOfType<Humanoid>();PartInstance* torso=h?h->getTorso():NULL;
        if(torso && h->getHealth()>0){if(op=="LAUNCH")torso->setLinearVelocity(delta);
            else{G3D::CoordinateFrame cf=torso->getCoordinateFrame();cf.translation+=delta;torso->setCoordinateFrame(cf);}}
        return;}
    if(op=="BOOM"){G3D::Vector3 at;float radius;
        if(vector(in,at)&&in>>radius && radius>0 && radius<=100){
            boost::shared_ptr<Explosion> e=Creatable<Instance>::create<Explosion>();
            e->setVisualOnly();e->setBlastRadius(radius);Explosion::propPosition.setValue(e.get(),at);e->setParent(dm->getWorkspace());
            dm->create<Soundscape::SoundService>()->playSound(BOMB_SOUND);}
        return;}
    if(op=="SFX"){std::string sound,id;in>>sound>>id;Instance* emitter=local->getCharacter();
        if(id!="local"){std::map<std::string,Remote>::iterator r=others.find(id);emitter=(r!=others.end()&&!r->second.parts.empty())?r->second.parts[0]:NULL;}
        else if(local->getCharacter())emitter=local->getCharacter()->findFirstChildByName("Torso");
        if(sound=="slash")effectSound(emitter,"swordslash.wav");else if(sound=="lunge")effectSound(emitter,"swordlunge.wav");else if(sound=="equip")effectSound(emitter,"unsheath.wav");return;}
    if(op=="UNSHOT"){std::string id;in>>id;std::map<std::string,Shot>::iterator shot=shots.find(id);if(shot!=shots.end()){shot->second.part->setParent(NULL);shots.erase(shot);}return;}
    if(op=="SHOT"){std::string id,kind;G3D::Vector3 pos,velocity;int brick;
        if(!(in>>id>>kind)||!vector(in,pos)||!vector(in,velocity)||!(in>>brick)||shots.size()>512)return;
        Shot& shot=shots[id];bool fresh=!shot.part;if(!shot.part){shot.part=Creatable<Instance>::create<PartInstance>();shot.part->setName("Projectile");shot.part->setAnchored(true);shot.part->setCanCollide(false);
            if(kind!="rocket")shot.part->setPartTypeXml(Part::BALL_PART);
            shot.part->setPartSizeXml(kind=="rocket"?G3D::Vector3(.55f,.55f,2.f):G3D::Vector3(1,1,1)*(kind=="bomb"?1.5f:kind=="superball"?1.f:.4f));}
        shot.part->setColor(BrickColor(brick));shot.position=pos;shot.velocity=velocity;shot.at=GetTickCount();
        G3D::CoordinateFrame cf(pos);if(velocity.length()>0.01f)cf.lookAt(pos+velocity);
        shot.part->setCoordinateFrame(cf);if(!shot.part->getParent())shot.part->setParent(dm->getWorkspace());
        if(fresh && kind=="rocket")effectSound(shot.part.get(),"RocketWhoosh.wav");
        if(fresh && kind=="pellet")effectSound(shot.part.get(),"SlingshotFire.wav");return;}
    if(op=="WORLDRESET"){for(std::map<int,Block>::iterator i=blocks.begin();i!=blocks.end();++i){Block& b=i->second;b.part->setCoordinateFrame(b.initial);if(b.size.x>0){b.part->setPartSizeXml(b.size);b.part->setColor(b.color);}b.part->setTransparency(b.alpha);b.part->setCanCollide(b.collides);}return;}
    if(op=="PART"){int id,gone,brick,solid;G3D::Vector3 p,size;float x,y,z,w,alpha;if(!(in>>id>>gone)||id<0||id>50000||!vector(in,p)||!(in>>x>>y>>z>>w)||!vector(in,size)||!(in>>brick>>alpha>>solid))return;
        Block& b=blocks[id];if(!b.part){if(gone){blocks.erase(id);return;} b.part=Creatable<Instance>::create<PartInstance>();b.part->setName("Part");b.part->setAnchored(true);b.part->setParent(dm->getWorkspace());b.initial=G3D::CoordinateFrame(rotation(x,y,z,w),p);b.alpha=1;b.collides=false;}
        b.part->setTransparency(gone?1.f:1-alpha);b.part->setCanCollide(!gone && solid!=0);
        if(!gone){int shape;std::string title;if(in>>shape>>title){
            b.part->setName(decode(title));
            b.part->setPartTypeXml(shape==0?Part::BALL_PART:shape==3?Part::CYLINDER_PART:Part::BLOCK_PART);
        }b.part->setPartSizeXml(size);b.part->setCoordinateFrame(G3D::CoordinateFrame(rotation(x,y,z,w),p));b.part->setColor(BrickColor(brick));}return;}
}
void update(DataModel* dm){
    if(!active())return;
    Network::Player* p=Network::Players::findLocalPlayer(dm);if(!p)return;
    {
        DataModel::Lock guard(dm);equipped(p);if(!indexed)indexBlocks(dm->getWorkspace());
        char buffer[16384];int n;
        for(int i=0;i<16;++i){n=recv(peer,buffer,sizeof(buffer),0);if(n>0)received.append(buffer,n);else{if(n==0||WSAGetLastError()!=WSAEWOULDBLOCK)failed=true;break;}}
        size_t end;int handled=0;while((end=received.find('\n'))!=std::string::npos && handled++<1500){consume(dm,p,received.substr(0,end));received.erase(0,end+1);}
        if(received.size()>4*1024*1024)failed=true;
        DWORD now=GetTickCount();
        for(size_t i=audio.size();i>0;--i)if(now-audio[i-1].at>7000){audio[i-1].sound->setParent(NULL);audio.erase(audio.begin()+i-1);}
        for(std::map<std::string,Remote>::iterator it=others.begin();it!=others.end();++it){
            Remote& r=it->second;if(!r.visible)continue;G3D::CoordinateFrame frame=r.start.lerp(r.goal,std::min(1.f,(now-r.receivedAt)/50.f));
            for(size_t n=0;n<r.parts.size();++n)r.parts[n]->setCoordinateFrame(frame*r.offsets[n]);}
        for(std::map<std::string,Shot>::iterator it=shots.begin();it!=shots.end();++it){Shot& shot=it->second;G3D::CoordinateFrame cf=shot.part->getCoordinateFrame();cf.translation=shot.position+shot.velocity*std::min(.14f,(now-shot.at)*.001f);shot.part->setCoordinateFrame(cf);}
        if(vertical.live && now-vertical.at<250 && p->getCharacter()){
            Humanoid* h=p->getCharacter()->findFirstChildOfType<Humanoid>();PartInstance* torso=h?h->getTorso():NULL;
            float dt=vertical.tick?std::min(.06f,(now-vertical.tick)*.001f):.016f;vertical.tick=now;
            if(torso && h->getHealth()>0 && (!jumpRequested || now-jumpRequested>=300)){
                bool landed=vertical.grounded && now-vertical.groundSince>=110;
                float age=vertical.grounded?0.f:std::min(.07f,(now-vertical.at)*.001f);
                float target=vertical.feet+torsoHeight(h)+vertical.velocity*age-98.1f*age*age;
                G3D::CoordinateFrame cf=torso->getCoordinateFrame();float difference=target-cf.translation.y;
                if(landed && !jumpHeld)h->setJump(false);
                if((landed||!vertical.grounded) && fabs(difference)>(landed?.18f:.55f)){
                    cf.translation.y+=G3D::clamp(difference*std::min(1.f,dt*20.f),-100.f*dt,100.f*dt);
                    torso->setCoordinateFrame(cf);G3D::Vector3 v=torso->getLinearVelocity();
                    v.y=landed?0.f:G3D::clamp(vertical.velocity-196.2f*age,-160.f,220.f);torso->setLinearVelocity(v);
                }
            }
        }
        if(now-lastInput>=15 && p->getCharacter()){
            Humanoid* h=p->getCharacter()->findFirstChildOfType<Humanoid>();ControllerService* c=dm->find<ControllerService>();
            if(h){G3D::Vector3 v=h->getWalkDirection();bool jump=c && c->getHardwareDevice() && c->getHardwareDevice()->keyDown(SDLK_SPACE);
                std::ostringstream out;out<<"INPUT "<<v.x<<" "<<v.z<<" "<<((jumpQueued || (jump&&!jumpHeld))?1:0);jumpHeld=jump;jumpQueued=false;
                if(h->getTorso()){G3D::Vector3 foot=h->getTorso()->getCoordinateFrame().translation;out<<" "<<foot.x<<" "<<foot.y-torsoHeight(h)<<" "<<foot.z;}
                sendLine(out.str());}lastInput=GetTickCount();}
        if(!sending.empty()){int written=send(peer,sending.data(),(int)sending.size(),0);if(written>0)sending.erase(0,written);else if(WSAGetLastError()!=WSAEWOULDBLOCK)failed=true;}
    }
    if(failed){close();ClassicGame::leave(dm);}
}
}
