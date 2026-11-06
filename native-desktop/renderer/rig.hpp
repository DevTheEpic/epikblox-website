#pragma once
// Original avatar clips and inverse bind matrices; no replacement avatar geometry.
struct Rotation{float x=0,y=0,z=0,w=1;};
inline Rotation rotation(const json&a){return a.is_array()&&a.size()==4?Rotation{a[0],a[1],a[2],a[3]}:Rotation{};}
inline Rotation blend(Rotation a,Rotation b,float t){float d=a.x*b.x+a.y*b.y+a.z*b.z+a.w*b.w;if(d<0){b={-b.x,-b.y,-b.z,-b.w};d=-d;}float u=1-t,v=t;if(d<.9995f){float angle=std::acos(std::clamp(d,-1.f,1.f)),s=std::sin(angle);u=std::sin((1-t)*angle)/s;v=std::sin(t*angle)/s;}return {a.x*u+b.x*v,a.y*u+b.y*v,a.z*u+b.z*v,a.w*u+b.w*v};}
struct BonePose{V3 p;Rotation q;};
struct RigPlayback{std::string clip;double time=0,toolTime=0,transition=0;int attack=0,slot=0;std::array<BonePose,9>current{},previous{};bool initialized=false;};
struct Rig {
 json data;std::map<std::string,RigPlayback>playback;
 std::array<BonePose,9>rest{};std::array<M4,6>inverseBind{};std::array<int,6>joints{};M4 model=M4::identity();
 void load(const fs::path&assets){std::ifstream f(assets/"avatar-rig.json");f>>data;for(int i=0;i<9;i++){auto&node=data["nodes"][i];rest[i]={vec(node.value("translation",json::array())),rotation(node.value("rotation",json::array()))};}for(int i=0;i<6;i++){joints[i]=data["bindings"][i]["node"];for(int k=0;k<16;k++)inverseBind[i].v[k]=data["bindings"][i]["inverseBind"][k];}float scale=data["scale"];model=transform(vec(data["offset"]),{scale,scale,scale},0,0,0,1);playback.clear();}
 void sample(std::array<BonePose,9>&pose,const std::string&name,double seconds,bool armOnly,bool armed){
  if(!data["clips"].contains(name))return;auto&clip=data["clips"][name];float duration=clip["duration"],time=std::max(0.f,float(seconds));bool looping=name=="Idle"||name=="Walk"||name=="Run"||name=="SlowWalk"||name=="Climb"||name=="Swim"||name=="SwimIdle"||name=="ToolHold";time=looping&&duration>0?std::fmod(time,duration):std::min(time,duration);
  for(const auto&track:clip["channels"]){int node=track["node"];if(node<0||node>=9||(armOnly&&node!=5)||(!armOnly&&armed&&node==5))continue;auto&times=track["times"];size_t a=0;while(a+1<times.size()&&times[a+1].get<float>()<time)a++;size_t b=std::min(a+1,times.size()-1);float start=times[a],end=times[b],t=end>start?std::clamp((time-start)/(end-start),0.f,1.f):0;auto&values=track["values"];if(track["path"]=="rotation")pose[node].q=blend(rotation(values[a]),rotation(values[b]),t);else if(track["path"]=="translation"){auto p=vec(values[a]);pose[node].p=p+(vec(values[b])-p)*t;}}
 }
 std::array<M4,9> advance(const json&player,double dt){auto id=player.value("id",std::string());auto&state=playback[id];auto clip=player.value("animation",player.value("state",std::string("Idle")));int slot=player.value("equipped",0),attack=player.value("attack",0);bool armed=slot>0;
  if(!state.initialized){state.current=state.previous=rest;state.initialized=true;}
  if(state.clip!=clip||state.slot!=slot){state.previous=state.current;state.transition=0;if(state.clip!=clip)state.time=0;state.clip=clip;state.slot=slot;}
  state.time+=dt;state.toolTime+=dt;state.transition+=dt;if(attack!=state.attack){state.attack=attack;state.toolTime=0;}
  auto target=rest;sample(target,clip,state.time,false,armed);
  if(armed){auto action=player.value("attackName",std::string());if(!data["clips"].contains(action)||state.toolTime>data["clips"][action]["duration"].get<float>())action="ToolHold";sample(target,action,state.toolTime,true,false);}
  float t=std::min(1.f,float(state.transition/.32));t=t*t*(3-2*t);for(int i=0;i<9;i++){state.current[i].p=state.previous[i].p+(target[i].p-state.previous[i].p)*t;state.current[i].q=blend(state.previous[i].q,target[i].q,t);}
  std::array<M4,9>world;for(int i=0;i<9;i++)world[i]=M4::identity();for(int i=2;i<9;i++){auto&b=state.current[i];auto q=b.q;world[i]=transform(b.p,{1,1,1},q.x,q.y,q.z,q.w);if(i>=4)world[i]=world[3]*world[i];else if(i==3)world[i]=world[2]*world[i];}return world;
 }
};
