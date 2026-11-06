#pragma once
#include "math.hpp"
#include "gl.hpp"
#include "../vendor/json.hpp"
#include <filesystem>
#include <fstream>
#include <vector>
#include <map>
#include <cstring>
#include <array>
using json=nlohmann::json;namespace fs=std::filesystem;
struct Vertex{V3 p,n;float uv0[4]{},uv1[4]{},uv2[4]{};V3 weights;};static_assert(sizeof(Vertex)==21*sizeof(float));
struct Instance{M4 matrix=M4::identity();float color[4]{1,1,1,1};float extent[4]{1,1,1,0};};
inline V3 vec(const json&a,V3 fallback={}){return a.is_array()&&a.size()>=3?V3{a[0],a[1],a[2]}:fallback;}
inline float linear(float x){return x<=.04045f?x/12.92f:std::pow((x+.055f)/1.055f,2.4f);}
struct Mesh{GLuint vao=0,vertices=0,instances=0;GLsizei count=0;size_t capacity=0;Mesh(const std::vector<Vertex>&v,size_t n=1){count=(GLsizei)v.size();capacity=std::max<size_t>(n,1);gl::GenVertexArrays(1,&vao);gl::BindVertexArray(vao);gl::GenBuffers(1,&vertices);gl::BindBuffer(GL_ARRAY_BUFFER,vertices);gl::BufferData(GL_ARRAY_BUFFER,v.size()*sizeof(Vertex),v.data(),GL_STATIC_DRAW);int sizes[]={3,3,4,4,4,3};size_t offset=0;for(int i=0;i<6;i++){gl::EnableVertexAttribArray(i);gl::VertexAttribPointer(i,sizes[i],GL_FLOAT,GL_FALSE,sizeof(Vertex),(void*)offset);offset+=sizes[i]*sizeof(float);}gl::GenBuffers(1,&instances);gl::BindBuffer(GL_ARRAY_BUFFER,instances);gl::BufferData(GL_ARRAY_BUFFER,capacity*sizeof(Instance),nullptr,GL_STREAM_DRAW);for(int i=0;i<6;i++){gl::EnableVertexAttribArray(6+i);gl::VertexAttribPointer(6+i,4,GL_FLOAT,GL_FALSE,sizeof(Instance),(void*)(i*4*sizeof(float)));gl::VertexAttribDivisor(6+i,1);}}
 Mesh(const Mesh&)=delete;~Mesh(){gl::DeleteBuffers(1,&vertices);gl::DeleteBuffers(1,&instances);gl::DeleteVertexArrays(1,&vao);}
 void upload(const Instance*v,size_t n){if(n>capacity)throw std::runtime_error("Instance buffer overflow");gl::BindVertexArray(vao);gl::BindBuffer(GL_ARRAY_BUFFER,instances);gl::BufferSubData(GL_ARRAY_BUFFER,0,n*sizeof(Instance),v);}
 void draw(size_t n){gl::BindVertexArray(vao);gl::DrawArraysInstanced(GL_TRIANGLES,0,count,(GLsizei)n);}
};
inline void triangle(std::vector<Vertex>&out,V3 a,V3 b,V3 c){auto n=unit(cross(b-a,c-a));for(auto p:{a,b,c}){Vertex v;v.p=p;v.n=n;v.uv0[0]=p.x/12;v.uv0[1]=p.z/12;out.push_back(v);}}
inline std::vector<Vertex> primitive(int shape){std::vector<Vertex>v;if(shape==1){V3 axes[]={{1,0,0},{0,1,0},{0,0,1}};for(int d=0;d<3;d++)for(float sign:{-1.f,1.f}){auto n=axes[d]*(sign*.5f),u=axes[(d+1)%3]*.5f,w=axes[(d+2)%3]*(sign*.5f);triangle(v,n-u-w,n+u-w,n+u+w);triangle(v,n-u-w,n+u+w,n-u+w);}return v;}
 const float pi=3.14159265359f;int steps=24;
 if(shape==0){auto at=[&](float a,float b){return V3{std::sin(a)*std::cos(b)*.5f,std::cos(a)*.5f,std::sin(a)*std::sin(b)*.5f};};for(int y=0;y<12;y++)for(int x=0;x<steps;x++){auto a=at(y*pi/12,x*2*pi/steps),b=at((y+1)*pi/12,x*2*pi/steps),c=at(y*pi/12,(x+1)*2*pi/steps),d=at((y+1)*pi/12,(x+1)*2*pi/steps);triangle(v,a,b,c);triangle(v,c,b,d);}for(auto&x:v)x.n=unit(x.p);}
 else for(int i=0;i<steps;i++){float a=i*2*pi/steps,b=(i+1)*2*pi/steps;V3 p{std::cos(a)*.5f,-.5f,std::sin(a)*.5f},q{std::cos(b)*.5f,-.5f,std::sin(b)*.5f};triangle(v,p,p+V3{0,1,0},q);triangle(v,q,p+V3{0,1,0},q+V3{0,1,0});triangle(v,{0,.5f,0},q+V3{0,1,0},p+V3{0,1,0});triangle(v,{0,-.5f,0},p,q);}return v;}
inline std::vector<Vertex> meshFile(const fs::path&p){std::ifstream f(p,std::ios::binary);char magic[4];uint32_t count=0;f.read(magic,4);f.read((char*)&count,4);if(!f||std::memcmp(magic,"EPT1",4)||count>2000000||count%3||fs::file_size(p)!=8+uint64_t(count)*sizeof(Vertex))throw std::runtime_error("Invalid mesh cache");std::vector<Vertex>v(count);f.read((char*)v.data(),v.size()*sizeof(Vertex));if(!f)throw std::runtime_error("Incomplete mesh cache");for(auto&a:v)if(!std::isfinite(a.p.x)||!std::isfinite(a.p.y)||!std::isfinite(a.p.z))throw std::runtime_error("Invalid mesh position");return v;}
GLuint texture(const fs::path&,bool,bool);
#include "rig.hpp"
struct Batch{int material=0;GLuint textureId=0;std::unique_ptr<Mesh>mesh;std::vector<Instance>all,visible;std::vector<float>radii;bool transparent=false;};
struct Scene{json map;size_t avatarStart=0,projectileBatch=0;Rig rig;json grips;std::map<int,size_t>toolBatches;std::vector<GLuint>ownedTextures;std::map<int,std::pair<size_t,size_t>> partRefs;std::map<std::string,float> phases;std::vector<Batch>batches;float water=-100000;size_t partCount=0;V3 spawn{0,2,60};bool night=false;size_t visibleCount=0,drawCalls=0;
 void load(const fs::path&assets,const std::string&name,fs::path mapRoot={},bool gameplay=false){batches.clear();partRefs.clear();toolBatches.clear();for(auto t:ownedTextures)glDeleteTextures(1,&t);ownedTextures.clear();rig.load(assets);std::ifstream gf(assets/"grips.json");gf>>grips;if(mapRoot.empty())mapRoot=assets;std::ifstream file(mapRoot/"maps"/(name+".json"));if(!file)throw std::runtime_error("Map missing");file>>map;if(map.contains("spawns")&&!map["spawns"].empty())spawn=vec(map["spawns"][0]);else spawn={0,2,60};night=map.value("clockHour",14)<6||map.value("clockHour",14)>19;partCount=0;std::map<std::pair<int,bool>,std::vector<Instance>>parts;std::map<std::pair<int,bool>,std::vector<int>>ids;int partId=-1;
 for(auto&p:map.value("parts",json::array())){partId++;float alpha=p.value("alpha",1.f);if(alpha<=0)continue;partCount++;int shape=p.value("visualShape",p.value("shape",1));auto pos=vec(p.value("visualPosition",p.value("p",json::array()))),size=vec(p.value("visualSize",p.value("s",json::array())),{1,1,1});size={std::max(size.x,.01f),std::max(size.y,.01f),std::max(size.z,.01f)};auto q=p.value("q",json::array({0,0,0,1}));Instance a;a.matrix=transform(pos,size,q[0],q[1],q[2],q[3]);if(shape==2){auto rotate=transform({}, {1,1,1},0,0,.70710678f,.70710678f);a.matrix=transform(pos,{1,1,1},q[0],q[1],q[2],q[3])*rotate*transform({},{size.y,size.x,size.z},0,0,0,1);std::swap(size.x,size.y);}std::string color=p.value("color",std::string("#999999"));unsigned c=0x999999;try{c=std::stoul(color.substr(1),nullptr,16);}catch(...){}a.color[0]=linear(((c>>16)&255)/255.f);a.color[1]=linear(((c>>8)&255)/255.f);a.color[2]=linear((c&255)/255.f);a.color[3]=alpha;a.extent[0]=size.x;a.extent[1]=size.y;a.extent[2]=size.z;parts[{shape,alpha<.99f}].push_back(a);ids[{shape,alpha<.99f}].push_back(partId);}
 for(auto&[key,all]:parts){for(size_t i=0;i<ids[key].size();i++)partRefs[ids[key][i]]={batches.size(),i};Batch b;b.material=key.first==1?1:0;b.transparent=key.second;b.all=std::move(all);b.visible.reserve(b.all.size());for(auto&a:b.all)b.radii.push_back(length({a.extent[0],a.extent[1],a.extent[2]})*.5f);b.mesh=std::make_unique<Mesh>(primitive(key.first),b.all.size());batches.push_back(std::move(b));}
 if(map.contains("terrain")){auto&t=map["terrain"];water=t.value("waterLevel",-100000.f);if(fs::exists(mapRoot/(name+".chunks.json"))){std::ifstream f(mapRoot/(name+".chunks.json"));json chunks;f>>chunks;if(chunks.size()>1024)throw std::runtime_error("Terrain cache exceeds its tile budget");for(auto&chunk:chunks){auto file=chunk["file"].get<std::string>();if(file.find_first_not_of("abcdefghijklmnopqrstuvwxyz-0123456789.")!=std::string::npos||file.find("..")!=std::string::npos)throw std::runtime_error("Invalid terrain tile");Batch b;b.material=2;b.mesh=std::make_unique<Mesh>(meshFile(mapRoot/file));Instance i;i.matrix=transform(vec(chunk["center"]),{1,1,1},0,0,0,1);b.all.push_back(i);b.visible.reserve(1);b.radii.push_back(chunk["radius"]);batches.push_back(std::move(b));}}else{Batch b;b.material=2;b.mesh=std::make_unique<Mesh>(meshFile(mapRoot/(name+".mesh")));b.all.push_back(Instance{});b.visible.reserve(1);b.radii.push_back(100000);batches.push_back(std::move(b));}
  std::vector<Vertex>wet;int cols=t["columns"],rows=t["rows"];float cell=t["cell"];auto point=[&](int x,int z){return V3{t["origin"][0].get<float>()+x*cell,t["heights"][z*(cols+1)+x],t["origin"][1].get<float>()+z*cell};};
  auto clip=[&](V3 a,V3 b,V3 c){V3 tri[]={a,b,c};std::vector<V3>v;v.reserve(5);for(int k=0;k<3;k++){auto p=tri[k],q=tri[(k+1)%3];if(p.y<water)v.push_back({p.x,water+.025f,p.z});if((p.y<water)!=(q.y<water)){auto r=p+(q-p)*((water-p.y)/(q.y-p.y));r.y=water+.025f;v.push_back(r);}}for(size_t k=1;k+1<v.size();k++)triangle(wet,v[0],v[k],v[k+1]);};
  for(int z=0;z<rows;z++)for(int x=0;x<cols;x++){auto a=point(x,z),b=point(x+1,z),c=point(x,z+1),d=point(x+1,z+1);clip(a,c,b);clip(b,c,d);}if(!wet.empty()){Batch w;w.material=3;w.transparent=true;w.mesh=std::make_unique<Mesh>(wet);w.all.push_back(Instance{});w.visible.reserve(1);w.radii.push_back(100000);batches.push_back(std::move(w));}
 }else water=-100000;
 // Bind pose is only displayed in renderer-comparison mode. Game mode uses the real roster.
 avatarStart=batches.size();
 std::ifstream avatarFile(assets/"avatar.json");json avatar;avatarFile>>avatar;for(auto&a:avatar){Batch b;b.material=0;b.mesh=std::make_unique<Mesh>(meshFile(assets/a["file"].get<std::string>()),32);Instance i;i.matrix=transform(spawn,{1,1,1},0,0,0,1);for(int k=0;k<4;k++)i.color[k]=a["color"][k];if(!gameplay)b.all.push_back(i);b.visible.reserve(32);b.radii.assign(32,7);batches.push_back(std::move(b));}

 projectileBatch=batches.size();{Batch b;b.material=0;b.mesh=std::make_unique<Mesh>(primitive(0),128);b.radii.assign(128,3);b.visible.reserve(128);batches.push_back(std::move(b));}
 std::ifstream toolFile(assets/"tools.json");json ts;toolFile>>ts;for(auto&t:ts){Batch b;b.material=4;b.mesh=std::make_unique<Mesh>(meshFile(assets/t["mesh"].get<std::string>()),32);b.radii.assign(32,12);b.visible.reserve(32);toolBatches[t["slot"].get<int>()]=batches.size();batches.push_back(std::move(b));}
 {Batch b;b.material=0;b.mesh=std::make_unique<Mesh>(primitive(0),32);b.radii.assign(32,4);b.visible.reserve(32);toolBatches[4]=batches.size();batches.push_back(std::move(b));}
 }

 void applyParts(const json&states){
  for(const auto&s:states){if(!s.contains("id")||!s["id"].is_number_integer())continue;int id=s["id"];if(id<0||id>100000)continue;
   if(s.contains("definition")&&!partRefs.count(id)){
    auto part=s["definition"];while(map["parts"].size()<=size_t(id))map["parts"].push_back(nullptr);map["parts"][id]=part;
    Batch b;int shape=part.value("shape",1);b.material=shape==1?1:0;b.mesh=std::make_unique<Mesh>(primitive(shape));b.all.push_back(Instance{});b.radii.push_back(1);b.visible.reserve(1);partRefs[id]={batches.size(),0};batches.push_back(std::move(b));
   }
   auto it=partRefs.find(id);if(it==partRefs.end())continue;auto&b=batches[it->second.first];auto&a=b.all[it->second.second];auto&part=map["parts"][id];
   if(s.value("gone",false)){a.color[3]=0;continue;}
   if(s.contains("p")&&s.contains("q")){V3 pos=vec(s["p"]),size=vec(part.value("visualSize",part.value("s",json::array())),{1,1,1});
    if(part.contains("visualPosition"))pos=pos+vec(part["visualPosition"])-vec(part["p"]);
    auto q=s["q"];a.matrix=transform(pos,size,q[0],q[1],q[2],q[3]);
    if(part.value("shape",1)==2)a.matrix=transform(pos,{1,1,1},q[0],q[1],q[2],q[3])*transform({},{1,1,1},0,0,.70710678f,.70710678f)*transform({},{size.y,size.x,size.z},0,0,0,1);
    a.extent[0]=size.x;a.extent[1]=size.y;a.extent[2]=size.z;b.radii[it->second.second]=length(size)*.5f;
   }
   a.color[3]=part.value("alpha",1.f);auto color=s.value("color",part.value("color",std::string("#999999")));if(color.size()==7){unsigned c=std::stoul(color.substr(1),nullptr,16);a.color[0]=linear(((c>>16)&255)/255.f);a.color[1]=linear(((c>>8)&255)/255.f);a.color[2]=linear((c&255)/255.f);}
  }
 }
 void avatars(const json&players,const std::string&self,bool hideSelf,double dt){
  for(size_t i=0;i<6;i++)batches[avatarStart+i].all.clear();for(auto&[slot,index]:toolBatches)batches[index].all.clear();
  const char*colors[]={"head","torso","rightarm","leftarm","rightleg","leftleg"};const unsigned defaults[]={0xf5cd30,0x0d69ac,0xf5cd30,0xf5cd30,0x4b974b,0x4b974b};
  for(const auto&p:players){auto id=p.value("id",std::string());if(id.empty()||p.value("dead",false))continue;auto bones=rig.advance(p,dt);
   auto pos=vec(p.value("p",json::array()));auto q=p.value("q",json::array({0,0,0,1}));auto root=transform(pos,{1,1,1},q[0],q[1],q[2],q[3])*rig.model;
   if(!(hideSelf&&id==self))for(size_t i=0;i<6;i++){auto&b=batches[avatarStart+i];if(b.all.size()>=32)break;Instance a;a.matrix=root*bones[rig.joints[i]]*rig.inverseBind[i];
    unsigned c=defaults[i];auto cs=p.value("colors",json::object());if(cs.contains(colors[i])&&cs[colors[i]].is_string()){auto text=cs[colors[i]].get<std::string>();try{c=std::stoul(text.substr(1),nullptr,16);}catch(...){}}
    a.color[0]=linear(((c>>16)&255)/255.f);a.color[1]=linear(((c>>8)&255)/255.f);a.color[2]=linear((c&255)/255.f);b.all.push_back(a);
   }
   int slot=p.value("equipped",0);if(toolBatches.count(slot)&&slot<=int(grips.size())){auto&g=grips[slot-1];auto r=g["rotation"];float scale=g["scale"];Instance item;item.matrix=root*bones[5]*transform(vec(g["position"]),{scale,scale,scale},r[0],r[1],r[2],r[3]);if(slot==4){item.matrix=item.matrix*transform({},{2,2,2},0,0,0,1);item.color[0]=.08f;item.color[1]=.3f;item.color[2]=.7f;}auto&b=batches[toolBatches[slot]];if(b.all.size()<32)b.all.push_back(item);}
  }
  for(auto it=rig.playback.begin();it!=rig.playback.end();){bool present=false;for(auto&p:players)if(p.value("id",std::string())==it->first)present=true;if(!present)it=rig.playback.erase(it);else ++it;}
 }
 void projectiles(const json&items){auto&b=batches[projectileBatch];b.all.clear();for(auto&p:items){if(b.all.size()>=128)break;Instance a;auto kind=p.value("kind",std::string());float size=kind=="paintball"?1:2;auto q=p.value("q",json::array({0,0,0,1}));a.matrix=transform(vec(p.value("p",json::array())),{size,size,size},q[0],q[1],q[2],q[3]);std::string color=p.value("color",std::string("#a3a2a5"));unsigned c=0xa3a2a5;try{c=std::stoul(color.substr(1),nullptr,16);}catch(...){}a.color[0]=linear(((c>>16)&255)/255.f);a.color[1]=linear(((c>>8)&255)/255.f);a.color[2]=linear((c&255)/255.f);b.all.push_back(a);}}
 bool underwater(V3 p)const{if(p.y>=water||!map.contains("terrain"))return false;auto&t=map["terrain"];float x=(p.x-t["origin"][0].get<float>())/t["cell"].get<float>(),z=(p.z-t["origin"][1].get<float>())/t["cell"].get<float>();int cols=t["columns"],rows=t["rows"];if(x<0||z<0||x>=cols||z>=rows)return false;int i=(int)x,j=(int)z,k=j*(cols+1)+i;float a=x-i,b=z-j,h00=t["heights"][k],h10=t["heights"][k+1],h01=t["heights"][k+cols+1],h11=t["heights"][k+cols+2];float ground=a+b<=1?h00+(h10-h00)*a+(h01-h00)*b:h11+(h01-h11)*(1-a)+(h10-h11)*(1-b);return ground<water;}
 void draw(GLuint program,const M4&vp,V3 camera){Frustum frustum(vp);visibleCount=drawCalls=0;for(int pass=0;pass<2;pass++){if(pass){glEnable(GL_BLEND);glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);glDepthMask(GL_FALSE);}else{glDisable(GL_BLEND);glDepthMask(GL_TRUE);}for(auto&b:batches){if(b.transparent!=(pass==1))continue;b.visible.clear();for(size_t i=0;i<b.all.size();i++){auto&a=b.all[i];if(a.color[3]>0&&frustum.visible({a.matrix.v[12],a.matrix.v[13],a.matrix.v[14]},b.radii[i]))b.visible.push_back(a);}if(b.visible.empty())continue;if(b.transparent)std::sort(b.visible.begin(),b.visible.end(),[&](auto&a,auto&c){return length(V3{a.matrix.v[12],a.matrix.v[13],a.matrix.v[14]}-camera)>length(V3{c.matrix.v[12],c.matrix.v[13],c.matrix.v[14]}-camera);});b.mesh->upload(b.visible.data(),b.visible.size());if(b.textureId){gl::ActiveTexture(GL_TEXTURE0+8);glBindTexture(GL_TEXTURE_2D,b.textureId);}gl::Uniform1i(gl::GetUniformLocation(program,"material"),b.material);b.mesh->draw(b.visible.size());visibleCount+=b.visible.size();drawCalls++;}}glDepthMask(GL_TRUE);glDisable(GL_BLEND);}
};
