#pragma once
#include "../src/process.hpp"
#include <deque>
struct Game {
 epikproc::Child simulation;json state=json::object(),tools=json::array({1,2,3,4}),self=json::object();
 fs::path assets,mapRoot;std::string mapName="private-lab",title="EpikBlox",status="Connecting…",chatText;
 std::deque<std::string> chat;bool joined=false,failed=false,offline=false,menu=false,typing=false,locked=false,jump=false,fire=false,hasMap=false;
 float distance=14;double sentAt=0,lastState=0;int selected=0;std::string id;bool resetMap=false;json changes=json::array();
 void start(const fs::path&binary,const fs::path&runtime,const fs::path&assetsPath,const json&ticket,bool local){
  offline=local;assets=fs::absolute(assetsPath);mapRoot=assets;
  if(!simulation.start(runtime,{binary.parent_path()/"simulation.cjs",assets}))throw std::runtime_error("The native simulation process could not start.");
  simulation.send((local?json{{"type","local"}}:ticket).dump());
 }
 void drain(Scene&scene,double now){for(const auto&line:simulation.drain()){
  auto m=json::parse(line,nullptr,false);if(!m.is_object())continue;auto type=m.value("type",std::string());
  if(type=="map"){mapName=m.value("name",std::string());mapRoot=fs::u8path(m.value("root",std::string()));title=m.value("title",std::string("EpikBlox"));tools=m.value("tools",json::array());scene.load(assets,mapName,mapRoot,true);hasMap=true;}
  else if(type=="world-reset"){if(hasMap)scene.load(assets,mapName,mapRoot,true);}
  else if(type=="joined"){joined=true;failed=false;status=offline?"Local physics test":"Connected";id=m.value("id",std::string());std::cout<<json{{"type","joined"},{"gameId",m.value("gameId",std::string())},{"serverId",m.value("serverId",std::string())},{"title",title}}.dump()<<std::endl;}
  else if(type=="queued")status="Server full. Queue position: "+std::to_string(m.value("position",1))+". Esc to leave.";
  else if(type=="loading")status=m.value("message",std::string("Loading…"));
  else if(type=="disconnected"){failed=true;joined=false;status=m.value("message",std::string("Disconnected."));jump=fire=false;}
  else if(type=="state"){state=std::move(m);lastState=now;scene.applyParts(state.value("parts",json::array()));scene.night=state.value("clockHour",14.f)<6||state.value("clockHour",14.f)>19;
   for(auto&p:state.value("players",json::array()))if(p.value("id",std::string())==id){self=p;selected=p.value("equipped",0);}
   for(auto&e:state.value("events",json::array())){auto t=e.value("type",std::string());if(t=="chat"||t=="safechat")chat.push_back(e.value("name",std::string("Player"))+": "+e.value("text",std::string()));else if(t=="chat-error"||t=="error")chat.push_back(e.value("message",std::string("Action unavailable.")));while(chat.size()>8)chat.pop_front();}
  }
 }
 if(!simulation.alive()&&!failed){failed=true;joined=false;status="The simulation stopped. Reconnect or return to the game page.";}
 }
 bool blocked(bool focused)const{return !focused||menu||typing||failed||!joined||self.value("dead",false)||self.value("accountPaused",false);}
 void action(json value){if(!simulation.send(json{{"type","action"},{"value",value}}.dump())){failed=true;joined=false;status="The simulation stopped responding.";}}
 void equip(int index){if(index<0||index>=int(tools.size()))return;int slot=tools[index];action({{"type","tool"},{"op","equip"},{"slot",selected==slot?0:slot}});}
 void input(const Uint8*keys,float yaw,float pitch,bool focused,double now){
  if(now-sentAt<1./120)return;sentAt=now;bool stop=blocked(focused);V3 forward{std::sin(yaw),0,-std::cos(yaw)},right{std::cos(yaw),0,std::sin(yaw)};V3 move=stop?V3{}:forward*float(keys[SDL_SCANCODE_W]-keys[SDL_SCANCODE_S])+right*float(keys[SDL_SCANCODE_D]-keys[SDL_SCANCODE_A]);
  if(length(move)>1)move=unit(move);json m={{"type","input"},{"x",move.x},{"z",move.z},{"j",jump&&!stop},{"u",!stop&&keys[SDL_SCANCODE_E]!=0},{"d",!stop&&keys[SDL_SCANCODE_Q]!=0},{"yaw",yaw},{"pitch",pitch},{"distance",distance},{"active",!stop}};
  if((distance<1||locked)&&!stop)m["lookYaw"]=std::atan2(forward.x,forward.z);
  if(!simulation.send(m.dump())){failed=true;joined=false;status="The simulation stopped responding.";}jump=false;
 }
 void draw(HUD&hud,int w,int h){
  hud.box(12,12,220,35);hud.text(22,17,title,.75f);hud.text(16,51,"Esc: menu   /: chat",.64f);
  if(!joined){hud.box(w*.15f,h*.35f,w*.7f,145);hud.text(w*.15f+20,h*.35f+15,failed?"Connection interrupted":"Joining game",1);hud.text(w*.15f+20,h*.35f+56,status,.66f);if(failed)hud.text(w*.15f+20,h*.35f+96,"R: reconnect     Esc: return to game page",.75f);return;}
  auto players=state.value("players",json::array());hud.box(w-237,12,225,30+float(players.size())*31);hud.text(w-223,16,"Players",.7f);float y=46;for(auto&p:players){hud.text(w-223,y,p.value("name",std::string("Player")),.75f);hud.quad(w-225,y+29,200,1,.14f,.16f,.2f,1);y+=31;}
  y=h-115-26*float(chat.size());for(const auto&line:chat){hud.box(12,y,510,25,.6f);hud.text(20,y,line,.65f);y+=26;}
  if(typing){hud.box(12,h-110,510,36);hud.text(20,h-106,chatText+"|",.75f);}
  const char*names[]={"","Rocket","Sword","Slingshot","Ball","Bomb","Paint","Trowel","Grab","Clone","Delete","Boombox","EpikCola"};float start=w*.5f-tools.size()*42;
  for(size_t i=0;i<tools.size();i++){int slot=tools[i];float x=start+i*84;hud.box(x,h-68,78,55,slot==selected?.95f:.65f);if(slot==selected)hud.quad(x,h-68,78,3,.2f,.55f,1,1);hud.text(x+6,h-63,std::to_string((i+1)%10),.6f);hud.text(x+6,h-43,slot>0&&slot<13?names[slot]:"Tool",.55f);}
  float health=self.value("health",100.f),max=self.value("maxHealth",100.f);hud.box(12,h-55,175,34);hud.text(20,h-52,"Health "+std::to_string(int(health)),.7f);hud.quad(20,h-26,155*std::clamp(health/std::max(1.f,max),0.f,1.f),3,.2f,.7f,.35f,1);
  if(distance<1||locked){hud.quad(w*.5f-4,h*.5f,9,1,1,1,1,1);hud.quad(w*.5f,h*.5f-4,1,9,1,1,1,1);}
  auto hint=state.value("hint",std::string());if(!hint.empty()){hud.box(w*.25f,72,w*.5f,32);hud.text(w*.25f+10,76,hint,.7f);}
  if(menu){hud.box(w*.5f-200,h*.5f-100,400,200,.95f);hud.text(w*.5f-175,h*.5f-80,"EpikBlox",1.1f);hud.text(w*.5f-175,h*.5f-27,"Esc: resume\nR: reset character\nQ: leave game",.85f);}
 }
 ~Game(){simulation.send("{\"type\":\"stop\"}");simulation.close();}
};
