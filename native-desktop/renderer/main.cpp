#include "../src/process.hpp"
#include "scene.hpp"
#include "shaders.hpp"
#include <chrono>
#include <iostream>
#include <sstream>
#include <iomanip>
#define STB_IMAGE_IMPLEMENTATION
#ifdef _WIN32
#define STBI_WINDOWS_UTF8
#include <windows.h>
#include <shellapi.h>
#endif
#define STBI_ONLY_PNG
#define STBI_MAX_DIMENSIONS 8192
#include "../vendor/stb_image.h"
GLuint texture(const fs::path&path,bool srgb,bool repeat){int w,h,n;auto bytes=stbi_load(path.u8string().c_str(),&w,&h,&n,4);if(!bytes)throw std::runtime_error("Texture could not load: "+path.filename().string());GLuint id;glGenTextures(1,&id);glBindTexture(GL_TEXTURE_2D,id);glTexImage2D(GL_TEXTURE_2D,0,srgb?GL_SRGB8_ALPHA8:GL_RGBA8,w,h,0,GL_RGBA,GL_UNSIGNED_BYTE,bytes);stbi_image_free(bytes);gl::GenerateMipmap(GL_TEXTURE_2D);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR_MIPMAP_LINEAR);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,repeat?GL_REPEAT:GL_CLAMP_TO_EDGE);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,repeat?GL_REPEAT:GL_CLAMP_TO_EDGE);return id;}
void screenshot(const fs::path&path,int w,int h){std::vector<uint8_t>b(w*h*4),row(w*4);glPixelStorei(GL_PACK_ALIGNMENT,1);glReadPixels(0,0,w,h,GL_RGBA,GL_UNSIGNED_BYTE,b.data());for(int y=0;y<h/2;y++){auto*a=b.data()+y*w*4,*z=b.data()+(h-y-1)*w*4;std::memcpy(row.data(),a,w*4);std::memcpy(a,z,w*4);std::memcpy(z,row.data(),w*4);}auto*s=SDL_CreateRGBSurfaceWithFormatFrom(b.data(),w,h,32,w*4,SDL_PIXELFORMAT_RGBA32);if(!s||SDL_SaveBMP(s,path.u8string().c_str()))throw std::runtime_error("Screenshot could not save");SDL_FreeSurface(s);}
#include "hud.hpp"
#include "game.hpp"
int runRenderer(int argc,char**argv){SDL_SetMainReady();fs::path assets="renderer-assets",capture,report;std::string mapName="terrian-test";int frames=0,width=1280,height=800;bool benchmark=false,below=false,gameplay=false,offline=false,reconnect=false;fs::path binary=fs::absolute(fs::u8path(argv[0])),runtime=binary.parent_path()/"EpikSimulation.exe";json ticket;
 for(int i=1;i<argc;i++){std::string a=argv[i];auto next=[&](){if(i+1>=argc)throw std::runtime_error("Missing argument");return std::string(argv[++i]);};if(a=="--local"){gameplay=true;offline=true;mapName="private-lab";}else if(a=="--join"){gameplay=true;mapName="private-lab";}else if(a=="--runtime")runtime=fs::u8path(next());else if(a=="--assets")assets=fs::u8path(next());else if(a=="--map")mapName=next();else if(a=="--frames")frames=std::stoi(next());else if(a=="--capture")capture=fs::u8path(next());else if(a=="--report")report=fs::u8path(next());else if(a=="--benchmark")benchmark=true;else if(a=="--underwater")below=true;else if(a=="--small"){width=800;height=500;}}
 if(mapName.find_first_not_of("abcdefghijklmnopqrstuvwxyz-")!=std::string::npos)return 2;
 if(gameplay&&!offline){std::string line;char c;while(std::cin.get(c)&&c!='\n'){if(line.size()>=32768)return 2;line+=c;}ticket=json::parse(line,nullptr,false);if(!ticket.is_object())return 2;}
 SDL_Window*window=nullptr;SDL_GLContext context=nullptr;
 try{if(SDL_Init(SDL_INIT_VIDEO|SDL_INIT_TIMER))throw std::runtime_error(SDL_GetError());SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,3);SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_CORE);SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER,1);SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE,24);SDL_GL_SetAttribute(SDL_GL_FRAMEBUFFER_SRGB_CAPABLE,1);window=SDL_CreateWindow("EpikBlox — Native renderer comparison",SDL_WINDOWPOS_CENTERED,SDL_WINDOWPOS_CENTERED,width,height,SDL_WINDOW_OPENGL|SDL_WINDOW_RESIZABLE|SDL_WINDOW_ALLOW_HIGHDPI);if(!window)throw std::runtime_error(SDL_GetError());context=SDL_GL_CreateContext(window);if(!context)throw std::runtime_error(SDL_GetError());gl::load();SDL_GL_SetSwapInterval(benchmark?0:1);
 int iw,ih,channels;auto*icon=stbi_load((assets/"app-icon.png").u8string().c_str(),&iw,&ih,&channels,4);if(icon){auto*s=SDL_CreateRGBSurfaceWithFormatFrom(icon,iw,ih,32,iw*4,SDL_PIXELFORMAT_RGBA32);SDL_SetWindowIcon(window,s);SDL_FreeSurface(s);stbi_image_free(icon);}
 auto start=std::chrono::steady_clock::now();GLuint program=gl::program(vertexShader,fragmentShader),sky=gl::program(skyVertex,skyFragment),skyVAO;gl::GenVertexArrays(1,&skyVAO);GLuint textures[7];const char*names[]={"surfaces.png","grass.png","rock.png","sand.png","water.png","day-sky.png","night-sky.png"};for(int i=0;i<7;i++){gl::ActiveTexture(GL_TEXTURE0+i);textures[i]=texture(assets/names[i],i!=0,i<5);}gl::UseProgram(program);const char*samplers[]={"surfaces","grass","rock","sand","water"};for(int i=0;i<5;i++)gl::Uniform1i(gl::GetUniformLocation(program,samplers[i]),i);gl::Uniform1i(gl::GetUniformLocation(program,"toolTexture"),8);gl::UseProgram(sky);gl::Uniform1i(gl::GetUniformLocation(sky,"day"),5);gl::Uniform1i(gl::GetUniformLocation(sky,"nightSky"),6);
 Scene scene;scene.load(assets,mapName,{},gameplay);std::unique_ptr<Game>game;std::unique_ptr<HUD>hud;if(gameplay){game=std::make_unique<Game>();game->start(binary,runtime,assets,ticket,offline);ticket.clear();gl::ActiveTexture(GL_TEXTURE0+7);hud=std::make_unique<HUD>(assets);}double loadMs=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count();V3 camera=scene.spawn+V3{12,12,28};float yaw=-.35f,pitch=-.25f;if(below){camera={24,2.5f,16};pitch=.1f;}bool quit=false,drag=false,focused=true,minimized=false;int frame=0;std::vector<double>timings,cpu;timings.reserve(frames?frames:36000);cpu.reserve(timings.capacity());auto last=std::chrono::steady_clock::now(),lastTitle=last;double seconds=0;glEnable(GL_FRAMEBUFFER_SRGB);glEnable(GL_DEPTH_TEST);glDepthFunc(GL_LEQUAL);glDisable(GL_CULL_FACE);
 auto captureMouse=[&](bool on){drag=on&&SDL_SetRelativeMouseMode(SDL_TRUE)==0;if(!on)SDL_SetRelativeMouseMode(SDL_FALSE);SDL_CaptureMouse(drag?SDL_TRUE:SDL_FALSE);};
 while(!quit){auto frameStart=std::chrono::steady_clock::now();double dt=std::min(.05,std::chrono::duration<double>(frameStart-last).count());last=frameStart;
  if(game){game->drain(scene,seconds);if(game->failed||game->menu||game->typing)captureMouse(false);}
  SDL_Event e;
  while(SDL_PollEvent(&e)){
   if(e.type==SDL_QUIT)quit=true;
   if(e.type==SDL_WINDOWEVENT){if(e.window.event==SDL_WINDOWEVENT_FOCUS_LOST){focused=false;captureMouse(false);if(game){game->jump=game->fire=false;game->input(SDL_GetKeyboardState(nullptr),yaw,pitch,false,seconds+1);}}if(e.window.event==SDL_WINDOWEVENT_FOCUS_GAINED){focused=true;if(game)game->sentAt=0;}if(e.window.event==SDL_WINDOWEVENT_MINIMIZED){minimized=true;captureMouse(false);}if(e.window.event==SDL_WINDOWEVENT_RESTORED)minimized=false;}
   bool controls=!game||!game->blocked(focused);
   if(e.type==SDL_MOUSEBUTTONDOWN&&e.button.button==SDL_BUTTON_RIGHT&&focused&&controls)captureMouse(true);
   if(e.type==SDL_MOUSEBUTTONUP&&e.button.button==SDL_BUTTON_RIGHT&&(!game||(!game->locked&&game->distance>=1)))captureMouse(false);
   if(e.type==SDL_MOUSEMOTION&&drag&&controls){yaw-=e.motion.xrel*.003f;pitch=std::clamp(pitch-e.motion.yrel*.003f,-1.45f,1.45f);}
   if(game&&e.type==SDL_MOUSEWHEEL&&controls){game->distance=std::clamp(game->distance-e.wheel.y*2.f,0.f,40.f);captureMouse(game->distance<1||game->locked);}
   if(game&&e.type==SDL_TEXTINPUT&&game->typing){if(game->chatText.size()+std::strlen(e.text.text)<=160)game->chatText+=e.text.text;}
   if(game&&e.type==SDL_MOUSEBUTTONDOWN&&e.button.button==SDL_BUTTON_LEFT&&controls){int w,h;SDL_GetWindowSize(window,&w,&h);float x=e.button.x,y=e.button.y,start=w*.5f-game->tools.size()*42;
    if(y>=h-68&&x>=start&&x<start+game->tools.size()*84)game->equip(int((x-start)/84));
    else if(!(x>w-237&&y<45+game->state.value("players",json::array()).size()*31)&&!(x<530&&y>h-320))game->fire=true;
   }
   if(e.type==SDL_KEYDOWN&&!e.key.repeat){auto key=e.key.keysym.sym;
    if(game){
     if(game->typing){if(key==SDLK_RETURN){if(!game->chatText.empty())game->action({{"type","chat"},{"text",game->chatText}});game->chatText.clear();game->typing=false;SDL_StopTextInput();}else if(key==SDLK_ESCAPE){game->typing=false;SDL_StopTextInput();}else if(key==SDLK_BACKSPACE&&!game->chatText.empty()){do{auto c=(unsigned char)game->chatText.back();game->chatText.pop_back();if((c&0xc0)!=0x80)break;}while(!game->chatText.empty());}continue;}
     if(game->failed){if(key==SDLK_r&&!offline){reconnect=true;quit=true;}if(key==SDLK_ESCAPE)quit=true;continue;}
     if(key==SDLK_ESCAPE){game->menu=!game->menu;game->jump=game->fire=false;captureMouse(!game->menu&&(game->locked||game->distance<1));continue;}
     if(game->menu){if(key==SDLK_q)quit=true;if(key==SDLK_r){game->action({{"type","tool"},{"op","reset"}});game->menu=false;}continue;}
     if(key==SDLK_SLASH||key==SDLK_RETURN){game->typing=true;game->jump=game->fire=false;captureMouse(false);SDL_StartTextInput();continue;}
     if(key==SDLK_SPACE)game->jump=true;
     if(key==SDLK_LSHIFT){game->locked=!game->locked;captureMouse(game->locked||game->distance<1);}
     if(key>=SDLK_1&&key<=SDLK_9)game->equip(key-SDLK_1);if(key==SDLK_0)game->equip(9);
     if(key==SDLK_BACKQUOTE)game->action({{"type","tool"},{"op","equip"},{"slot",0}});
    }else{if(key==SDLK_ESCAPE){if(drag)captureMouse(false);else quit=true;}if(key==SDLK_n)scene.night=!scene.night;if(key==SDLK_F1||key==SDLK_F2||key==SDLK_F3){mapName=key==SDLK_F1?"terrian-test":key==SDLK_F2?"crossroads":"private-lab";scene.load(assets,mapName);camera=scene.spawn+V3{12,12,28};yaw=-.35f;pitch=-.25f;}}
   }
  }
  if(quit)break;seconds+=dt;
  if(minimized){if(game)game->input(SDL_GetKeyboardState(nullptr),yaw,pitch,false,seconds);SDL_Delay(50);last=std::chrono::steady_clock::now();continue;}
  V3 forward{std::sin(yaw)*std::cos(pitch),std::sin(pitch),-std::cos(yaw)*std::cos(pitch)},right=unit(cross(forward,{0,1,0})),up=cross(right,forward);auto*keys=SDL_GetKeyboardState(nullptr);
  if(game){game->input(keys,yaw,pitch,focused,seconds);if(game->joined){V3 head=vec(game->self.value("p",json::array()))+V3{0,5,0};float safe=game->distance;if(game->state.contains("camera")&&game->state["camera"].is_array())safe=std::min(safe,length(vec(game->state["camera"])-head));camera=head-forward*safe;scene.avatars(game->state.value("players",json::array()),game->id,safe<1,dt);scene.projectiles(game->state.value("projectiles",json::array()));
    if(game->fire&&!game->blocked(focused)){int mx,my,w,h;SDL_GetMouseState(&mx,&my);SDL_GetWindowSize(window,&w,&h);float ax=game->locked||game->distance<1?0:float(mx)/std::max(1,w)*2-1,ay=game->locked||game->distance<1?0:1-float(my)/std::max(1,h)*2;V3 ray=unit(forward+right*(ax*float(w)/std::max(1,h)*std::tan(35*3.14159265/180))+up*(ay*std::tan(35*3.14159265/180)));game->action({{"type","tool"},{"op",game->selected==12?"cola":"use"},{"aim",{ray.x,ray.y,ray.z}},{"rayOrigin",{camera.x,camera.y,camera.z}}});}
   }game->fire=false;
  }else if(focused){V3 direction=forward*float(keys[SDL_SCANCODE_W]-keys[SDL_SCANCODE_S])+right*float(keys[SDL_SCANCODE_D]-keys[SDL_SCANCODE_A])+V3{0,float(keys[SDL_SCANCODE_E]-keys[SDL_SCANCODE_Q]),0};if(length(direction)>.001f)camera=camera+unit(direction)*float(dt*(keys[SDL_SCANCODE_LSHIFT]?64:24));}
  SDL_GL_GetDrawableSize(window,&width,&height);if(!width||!height)continue;glViewport(0,0,width,height);float aspect=float(width)/height;bool wet=scene.underwater(camera);M4 vp=perspective(70*3.14159265f/180,aspect,.1f,1800)*look(camera,forward);glClear(GL_COLOR_BUFFER_BIT|GL_DEPTH_BUFFER_BIT);
  glDisable(GL_DEPTH_TEST);glDepthMask(GL_FALSE);gl::UseProgram(sky);gl::Uniform3f(gl::GetUniformLocation(sky,"forward"),forward.x,forward.y,forward.z);gl::Uniform3f(gl::GetUniformLocation(sky,"right"),right.x,right.y,right.z);gl::Uniform3f(gl::GetUniformLocation(sky,"up"),up.x,up.y,up.z);gl::Uniform2f(gl::GetUniformLocation(sky,"scale"),aspect*std::tan(35*3.14159265/180),std::tan(35*3.14159265/180));gl::Uniform1i(gl::GetUniformLocation(sky,"night"),scene.night);gl::Uniform1i(gl::GetUniformLocation(sky,"underwater"),wet);gl::BindVertexArray(skyVAO);glDrawArrays(GL_TRIANGLES,0,3);glDepthMask(GL_TRUE);glEnable(GL_DEPTH_TEST);
  gl::UseProgram(program);gl::UniformMatrix4fv(gl::GetUniformLocation(program,"viewProjection"),1,GL_FALSE,vp.v);gl::Uniform3f(gl::GetUniformLocation(program,"camera"),camera.x,camera.y,camera.z);gl::Uniform1f(gl::GetUniformLocation(program,"seconds"),seconds);gl::Uniform1i(gl::GetUniformLocation(program,"night"),scene.night);gl::Uniform1i(gl::GetUniformLocation(program,"underwater"),wet);scene.draw(program,vp,camera);
  if(game){int w,h;SDL_GetWindowSize(window,&w,&h);game->draw(*hud,w,h);hud->draw(w,h);}
  if(frames&&frame+1==frames&&!capture.empty())screenshot(capture,width,height);
  auto submitted=std::chrono::steady_clock::now();SDL_GL_SwapWindow(window);auto end=std::chrono::steady_clock::now();if(frame>=30&&timings.size()<timings.capacity()){timings.push_back(std::chrono::duration<double,std::milli>(end-frameStart).count());cpu.push_back(std::chrono::duration<double,std::milli>(submitted-frameStart).count());}frame++;
  auto error=glGetError();if(error!=GL_NO_ERROR)throw std::runtime_error("OpenGL error "+std::to_string(error));
  if(std::chrono::duration<double>(end-lastTitle).count()>1){lastTitle=end;std::ostringstream title;if(game)title<<"EpikBlox | "<<game->title<<" | "<<game->status;else title<<"EpikBlox | Native render test | "<<mapName<<" | "<<scene.drawCalls+1<<" draws | RMB look, WASD fly, Q/E height, F1-F3 maps, N night";SDL_SetWindowTitle(window,title.str().c_str());}
  if(frames&&frame>=frames)quit=true;if(!benchmark&&!focused)SDL_Delay(25);
 }
 captureMouse(false);auto percentile=[](std::vector<double>values,double p){if(values.empty())return 0.;std::sort(values.begin(),values.end());return values[std::min(values.size()-1,(size_t)(values.size()*p))];};double sum=0;for(auto t:timings)sum+=t;
 json result={{"renderer","EpikBlox C++ OpenGL 3.3"},{"gpu",reinterpret_cast<const char*>(glGetString(GL_RENDERER))},{"version",reinterpret_cast<const char*>(glGetString(GL_VERSION))},{"map",mapName},{"width",width},{"height",height},{"framesMeasured",timings.size()},{"warmupFrames",30},{"vsyncRequested",!benchmark},{"loadMs",loadMs},{"frameMsMedian",percentile(timings,.5)},{"frameMsP95",percentile(timings,.95)},{"frameMsP99",percentile(timings,.99)},{"cpuSubmissionMsMedian",percentile(cpu,.5)},{"averageFPS",sum>0?1000*timings.size()/sum:0},{"drawCalls",scene.drawCalls+1},{"visibleInstances",scene.visibleCount},{"parts",scene.partCount},{"online",game&&!offline&&game->joined},{"physicsTest",gameplay},{"localOnly",offline},{"nativeSimulation",gameplay},{"player",game?game->self:json(nullptr)},{"underwater",scene.underwater(camera)}};
 if(!report.empty()){std::ofstream out(report);out<<result.dump(2)<<'\n';}std::cout<<result.dump()<<'\n';if(reconnect)std::cout<<json{{"type","reconnect"}}.dump()<<std::endl;game.reset();hud.reset();scene.batches.clear();for(auto t:scene.ownedTextures)glDeleteTextures(1,&t);scene.ownedTextures.clear();glDeleteTextures(7,textures);gl::DeleteProgram(program);gl::DeleteProgram(sky);gl::DeleteVertexArrays(1,&skyVAO);SDL_GL_DeleteContext(context);context=nullptr;SDL_DestroyWindow(window);window=nullptr;SDL_Quit();return 0;
 }catch(const std::exception&e){std::cerr<<e.what()<<'\n';if(window)SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR,"EpikBlox renderer preview",e.what(),window);if(context)SDL_GL_DeleteContext(context);if(window)SDL_DestroyWindow(window);SDL_Quit();return 1;}}

#ifdef _WIN32
int WINAPI wWinMain(HINSTANCE,HINSTANCE,LPWSTR,int){int n=0;auto args=CommandLineToArgvW(GetCommandLineW(),&n);std::vector<std::string>text;std::vector<char*>argv;text.reserve(n);argv.reserve(n);for(int i=0;i<n;i++){int bytes=WideCharToMultiByte(CP_UTF8,0,args[i],-1,nullptr,0,nullptr,nullptr);std::string s(bytes,0);WideCharToMultiByte(CP_UTF8,0,args[i],-1,s.data(),bytes,nullptr,nullptr);s.pop_back();text.push_back(std::move(s));}LocalFree(args);for(auto&s:text)argv.push_back(s.data());return runRenderer(n,argv.data());}
#else
int main(int argc,char**argv){return runRenderer(argc,argv);}
#endif
