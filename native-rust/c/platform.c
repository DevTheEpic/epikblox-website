#include "platform.h"
#include "raylib.h"
#include "raymath.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#define MAX_MESHES 1024
static Mesh meshes[MAX_MESHES]; static int mesh_count;static unsigned int scene_epoch;
static Shader lit,sky_shader;static Texture2D sky_day,sky_night;static int render_style;static Material material; static Font font; static int font_owned;
static int mouse_mode; static Vector2 anchor;
static Color rgba(uint32_t c) {return (Color){c>>24,(c>>16)&255,(c>>8)&255,c&255};}
static const char *vertex_shader = "#version 330\nin vec3 vertexPosition;in vec2 vertexTexCoord;in vec3 vertexNormal;in vec4 vertexColor;in mat4 instanceTransform;uniform mat4 mvp;uniform vec3 bodyMin;uniform vec3 bodySize;out vec3 bodyPoint;out vec2 uv;out vec3 normal;out vec3 world;out vec3 local;out vec3 localNormal;out vec3 tangent;out vec3 bitangent;out vec4 color;void main(){vec4 p=instanceTransform*vec4(vertexPosition,1);bodyPoint=(vertexPosition-bodyMin)/max(bodySize,vec3(.00001))-.5;world=p.xyz;vec3 extent=vec3(length(instanceTransform[0].xyz),length(instanceTransform[1].xyz),length(instanceTransform[2].xyz));local=vertexPosition*extent;localNormal=vertexNormal;tangent=normalize(instanceTransform[0].xyz);bitangent=normalize(instanceTransform[2].xyz);uv=vertexTexCoord;color=vertexColor;normal=normalize(mat3(instanceTransform)*(vertexNormal/max(extent*extent,vec3(0.00001))));gl_Position=mvp*p;}";
static const char *fragment_shader = "#version 330\nin vec2 uv;in vec3 normal;in vec3 world;in vec3 local;in vec3 localNormal;in vec3 tangent;in vec3 bitangent;in vec4 color;uniform sampler2D texture0;uniform sampler2D grass;uniform sampler2D rock;uniform sampler2D sand;uniform vec4 colDiffuse;uniform int style;uniform vec3 eye;uniform int night;uniform int bodyPart;uniform int apparel;in vec3 bodyPoint;out vec4 finalColor;\nvec4 cloth(sampler2D tex,vec3 p,vec3 n){vec3 a=abs(n);int face=0;vec2 uv=p.xy+.5;if(a.z>=a.x&&a.z>=a.y){if(n.z<0.){face=1;uv.x=.5-p.x;}}else if(a.x>=a.y){if(n.x<0.){face=2;uv.x=p.z+.5;}else{face=3;uv.x=.5-p.z;}}else if(n.y>0.){face=4;uv.y=.5-p.z;}else{face=5;uv.y=p.z+.5;}vec4 r;if(bodyPart==1){vec4 rs[6]=vec4[6](vec4(231,74,128,128),vec4(427,74,128,128),vec4(165,74,64,128),vec4(361,74,64,128),vec4(231,8,128,64),vec4(231,204,128,64));r=rs[face];}else if(bodyPart==2||bodyPart==4){vec4 rs[6]=vec4[6](vec4(217,355,64,128),vec4(85,355,64,128),vec4(151,355,64,128),vec4(19,355,64,128),vec4(217,289,64,64),vec4(217,485,64,64));r=rs[face];}else{vec4 rs[6]=vec4[6](vec4(308,355,64,128),vec4(440,355,64,128),vec4(506,355,64,128),vec4(374,355,64,128),vec4(308,289,64,64),vec4(308,485,64,64));r=rs[face];}uv=clamp(uv,0.,1.);return texture(tex,vec2((r.x+1.5+uv.x*(r.z-3.))/585.,(r.y+1.5+(1.-uv.y)*(r.w-3.))/559.));}\nvoid main(){vec3 n=normalize(normal);vec3 c=colDiffuse.rgb;if(style==0)c*=color.rgb;if(style==1&&abs(localNormal.y)>0.9){vec2 surface=local.xz/vec2(2.,4.)+.5;vec2 tile=vec2(fract(surface.x),(localNormal.y>0.?0.:.1)+fract(surface.y)*.1);vec2 dx=dFdx(surface)*vec2(1.,.1),dy=dFdy(surface)*vec2(1.,.1);c*=textureGrad(texture0,tile,dx,dy).rgb*2.;vec3 relief=textureGrad(texture0,tile+vec2(0.,.5),dx,dy).rgb*2.-1.;n=normalize(normalize(tangent)*relief.x+normalize(bitangent)*relief.y+n*relief.z);}if(style==2){vec2 tile=world.xz/12.;c=texture(grass,tile).rgb*color.r+texture(sand,tile).rgb*color.g+texture(rock,tile).rgb*color.b;}if(style==3){vec3 p=bodyPoint;vec3 en=normalize(localNormal);vec4 ink;if((apparel&2)!=0&&(bodyPart==1||bodyPart>=4)){ink=cloth(rock,p,en);c=mix(c,ink.rgb,ink.a);}if((apparel&1)!=0&&(bodyPart==1||bodyPart==2||bodyPart==3)){ink=cloth(grass,p,en);c=mix(c,ink.rgb,ink.a);}if(en.z>.5&&p.z>.25){vec2 v=p.xy+vec2(.5);if(bodyPart==0){v=p.xy/vec2(.45,.9)+.5;if(all(greaterThanEqual(v,vec2(0)))&&all(lessThanEqual(v,vec2(1)))){ink=texture(texture0,vec2(v.x,1.-v.y));c=mix(c,ink.rgb,ink.a);}}else if(bodyPart==1){if((apparel&4)!=0){ink=texture(sand,vec2(v.x,1.-v.y));c=mix(c,ink.rgb,ink.a);}else if((apparel&3)==0){v=(p.xy-vec2(.12,.15))/vec2(.28,.18);if(all(greaterThanEqual(v,vec2(0)))&&all(lessThanEqual(v,vec2(1)))){ink=texture(texture0,vec2(v.x,1.-v.y));c=mix(c,ink.rgb,ink.a);}}}}}float diffuse=max(dot(n,normalize(vec3(-.5,.69,.45))),0.);c*=night==1?(.24+.2*diffuse):(.47+.53*diffuse);float fog=smoothstep(450.,1400.,distance(world,eye));c=mix(c,night==1?vec3(.04,.06,.15):vec3(.66,.8,.91),fog);finalColor=vec4(c,colDiffuse.a);}";
static const char *sky_fragment = "#version 330\nuniform sampler2D texture0;uniform vec3 forward;uniform vec3 right;uniform vec3 up;uniform vec2 screen;uniform int night;out vec4 finalColor;vec2 atlas(vec3 d){vec3 a=abs(d);vec2 f,c;if(a.x>=a.y&&a.x>=a.z){if(d.x>0.){f=vec2(-d.z,-d.y)/a.x;c=vec2(3,1);}else{f=vec2(d.z,-d.y)/a.x;c=vec2(1,1);}}else if(a.y>=a.z){if(d.y>0.){f=vec2(d.x,d.z)/a.y;c=vec2(2,0);}else{f=vec2(d.x,-d.z)/a.y;c=vec2(2,2);}}else{if(d.z>0.){f=vec2(d.x,-d.y)/a.z;c=vec2(2,1);}else{f=vec2(-d.x,-d.y)/a.z;c=vec2(0,1);}}return(c+clamp(f*.5+.5,vec2(.002),vec2(.998)))/vec2(4,3);}void main(){vec2 uv=gl_FragCoord.xy/screen*2.-1.;vec3 d=normalize(forward+right*uv.x*(screen.x/screen.y)*.63707026+up*uv.y*.63707026);vec3 c=texture(texture0,atlas(d)).rgb;if(night==0)c=mix(c,vec3(1,.93,.73),smoothstep(.9955,.996,dot(d,normalize(vec3(-.5,.69,.45)))));finalColor=vec4(c,1);}";
static int store_mesh(Mesh mesh){if(mesh_count>=MAX_MESHES){UnloadMesh(mesh);return -1;}meshes[mesh_count]=mesh;return mesh_count++;}
int ep_init(const char *assets,int width,int height,int hidden){
#ifdef _WIN32
 ep_win_prepare();
#endif
 SetTraceLogLevel(LOG_WARNING);SetConfigFlags(FLAG_WINDOW_RESIZABLE|FLAG_WINDOW_HIGHDPI|FLAG_MSAA_4X_HINT|(hidden?FLAG_WINDOW_HIDDEN:0));
 InitWindow(width,height,"EpikBlox");if(!IsWindowReady())return 0;SetWindowMinSize(800,600);SetExitKey(KEY_NULL);SetTargetFPS(120);
 char path[4096];snprintf(path,sizeof(path),"%s/app-icon.png",assets);if(FileExists(path)){Image icon=LoadImage(path);SetWindowIcon(icon);UnloadImage(icon);}
 font=GetFontDefault();snprintf(path,sizeof(path),"%s/font.ttf",assets);if(FileExists(path)){int points[1100],count=0;for(int cp=32;cp<592;cp++)points[count++]=cp;for(int cp=0x370;cp<0x500;cp++)points[count++]=cp;for(int cp=0x2010;cp<=0x2026;cp++)points[count++]=cp;font=LoadFontEx(path,40,points,count);font_owned=font.texture.id>0;SetTextureFilter(font.texture,TEXTURE_FILTER_BILINEAR);}
 ep_ui_init(&font);ep_ui_assets(assets);
 lit=LoadShaderFromMemory(vertex_shader,fragment_shader);lit.locs[SHADER_LOC_MATRIX_MODEL]=GetShaderLocationAttrib(lit,"instanceTransform");
 if(!IsShaderValid(lit)||lit.locs[SHADER_LOC_MATRIX_MODEL]<0||GetShaderLocation(lit,"style")<0){TraceLog(LOG_ERROR,"Native world shader failed to compile or link.");CloseWindow();return 0;}
 material=LoadMaterialDefault();material.shader=lit;
 const char *names[]={"surfaces.png","grass.png","rock.png","sand.png"};int maps[]={MATERIAL_MAP_DIFFUSE,MATERIAL_MAP_SPECULAR,MATERIAL_MAP_NORMAL,MATERIAL_MAP_ROUGHNESS};int locs[]={SHADER_LOC_MAP_DIFFUSE,SHADER_LOC_MAP_SPECULAR,SHADER_LOC_MAP_NORMAL,SHADER_LOC_MAP_ROUGHNESS};const char *uniforms[]={"texture0","grass","rock","sand"};for(int i=0;i<4;i++){snprintf(path,sizeof(path),"%s/%s",assets,names[i]);material.maps[maps[i]].texture=LoadTexture(path);GenTextureMipmaps(&material.maps[maps[i]].texture);SetTextureFilter(material.maps[maps[i]].texture,TEXTURE_FILTER_TRILINEAR);SetTextureFilter(material.maps[maps[i]].texture,TEXTURE_FILTER_ANISOTROPIC_8X);SetTextureWrap(material.maps[maps[i]].texture,TEXTURE_WRAP_REPEAT);lit.locs[locs[i]]=GetShaderLocation(lit,uniforms[i]);}
 sky_shader=LoadShaderFromMemory(NULL,sky_fragment);if(GetShaderLocation(sky_shader,"forward")<0){TraceLog(LOG_ERROR,"Native sky shader failed to compile or link.");CloseWindow();return 0;}snprintf(path,sizeof(path),"%s/day-sky.png",assets);sky_day=LoadTexture(path);snprintf(path,sizeof(path),"%s/night-sky.png",assets);sky_night=LoadTexture(path);

 store_mesh(GenMeshSphere(.5f,12,16));store_mesh(GenMeshCube(1,1,1));
 Mesh cylinder=GenMeshCylinder(.5f,1,24);for(int i=0;i<cylinder.vertexCount;i++){float x=cylinder.vertices[i*3],y=cylinder.vertices[i*3+1]-.5f; cylinder.vertices[i*3]=y;cylinder.vertices[i*3+1]=-x;float nx=cylinder.normals[i*3],ny=cylinder.normals[i*3+1];cylinder.normals[i*3]=ny;cylinder.normals[i*3+1]=-nx;}
 UpdateMeshBuffer(cylinder,0,cylinder.vertices,cylinder.vertexCount*3*sizeof(float),0);UpdateMeshBuffer(cylinder,2,cylinder.normals,cylinder.vertexCount*3*sizeof(float),0);store_mesh(cylinder);
 cylinder=GenMeshCylinder(.5f,1,24);for(int i=0;i<cylinder.vertexCount;i++)cylinder.vertices[i*3+1]-=.5f;UpdateMeshBuffer(cylinder,0,cylinder.vertices,cylinder.vertexCount*3*sizeof(float),0);store_mesh(cylinder);
#ifdef _WIN32
 ep_win_init(GetWindowHandle());if(!hidden)MaximizeWindow();
#endif
 ep_audio_init(assets);ep_avatar_init(assets);return 1;
}
unsigned int ep_scene_epoch(void){return scene_epoch;}
void ep_reset_scene(void){scene_epoch++;for(int i=4;i<mesh_count;i++)UnloadMesh(meshes[i]);mesh_count=4;}
void ep_close(void){ep_mouse_mode(0);ep_ui_close();ep_audio_close();ep_avatar_close();
#ifdef _WIN32
 ep_win_close();
#endif
 for(int i=0;i<mesh_count;i++){UnloadMesh(meshes[i]);}mesh_count=0;UnloadMaterial(material);UnloadShader(sky_shader);UnloadTexture(sky_day);UnloadTexture(sky_night);if(font_owned)UnloadFont(font);CloseWindow();}
void ep_mouse_mode(int mode){
#ifdef _WIN32
 ep_win_mouse(mode);
#else
 if(mode!=mouse_mode){if(mode){anchor=GetMousePosition();if(mode==2)anchor=(Vector2){GetScreenWidth()/2,GetScreenHeight()/2};}else SetMousePosition((int)anchor.x,(int)anchor.y);}
#endif
 mouse_mode=mode;}
void ep_poll(EpFrame *f){memset(f,0,sizeof(*f));f->dt=GetFrameTime();f->width=GetScreenWidth();f->height=GetScreenHeight();f->focused=IsWindowFocused()&&!IsWindowMinimized();f->close=WindowShouldClose();Vector2 m=GetMousePosition();f->mouse_x=m.x;f->mouse_y=m.y;f->wheel=GetMouseWheelMove();f->left=IsMouseButtonPressed(MOUSE_BUTTON_LEFT);f->right=IsMouseButtonDown(MOUSE_BUTTON_RIGHT);ep_ui_begin();
#ifdef _WIN32
 ep_win_poll(&f->dx,&f->dy,f->focused,f->right);
#else
 if(mouse_mode){f->dx=m.x-anchor.x;f->dy=m.y-anchor.y;SetMousePosition((int)anchor.x,(int)anchor.y);}if(!f->focused||(mouse_mode==1&&!f->right))ep_mouse_mode(0);
#endif
 int move[]={KEY_W,KEY_S,KEY_A,KEY_D,KEY_SPACE,KEY_LEFT_CONTROL};for(int i=0;i<6;i++)if(IsKeyDown(move[i]))f->keys|=1u<<i;
 int pressed[]={KEY_SPACE,KEY_ESCAPE,KEY_ENTER,KEY_TAB,KEY_SLASH,KEY_F10,KEY_F11,KEY_LEFT_SHIFT,KEY_R};for(int i=0;i<9;i++)if(IsKeyPressed(pressed[i]))f->pressed|=1u<<i;
 for(int i=0;i<10;i++)if(IsKeyPressed(i==9?KEY_ZERO:KEY_ONE+i))f->pressed|=1u<<(10+i);
}
void ep_begin(uint32_t color){BeginDrawing();ClearBackground(rgba(color));}
void ep_end(void){EndDrawing();}
void *ep_window_handle(void){return GetWindowHandle();}
void ep_world(const float *eye,const float *target){Camera3D c={.position={eye[0],eye[1],eye[2]},.target={target[0],target[1],target[2]},.up={0,1,0},.fovy=65,.projection=CAMERA_PERSPECTIVE};BeginMode3D(c);}
void ep_world_end(void){EndMode3D();}
int ep_mesh(const float *v,int count){if(count<3||count>60000||count%3)return -1;Mesh m={0};m.vertexCount=count;m.triangleCount=count/3;m.vertices=MemAlloc(count*3*sizeof(float));m.normals=MemAlloc(count*3*sizeof(float));m.texcoords=MemAlloc(count*2*sizeof(float));m.colors=MemAlloc(count*4);for(int i=0;i<count;i++){memcpy(m.vertices+i*3,v+i*21,12);memcpy(m.normals+i*3,v+i*21+3,12);memcpy(m.texcoords+i*2,v+i*21+6,8);int colored=fabsf(v[i*21+18])+fabsf(v[i*21+19])+fabsf(v[i*21+20])>0.0001f;for(int k=0;k<3;k++)m.colors[i*4+k]=colored?(unsigned char)(fminf(1,fmaxf(0,v[i*21+18+k]))*255):255;m.colors[i*4+3]=255;}UploadMesh(&m,false);return store_mesh(m);}
int ep_ept(const char *path){FILE *file=fopen(path,"rb");if(!file)return -1;unsigned char header[8];if(fread(header,1,8,file)!=8||memcmp(header,"EPT1",4)){fclose(file);return -1;}uint32_t n=header[4]|header[5]<<8|header[6]<<16|header[7]<<24;if(n>60000||n<3||n%3){fclose(file);return -1;}float *v=malloc(n*84);if(!v){fclose(file);return -1;}int result=-1;if(fread(v,84,n,file)==n)result=ep_mesh(v,n);free(v);fclose(file);return result;}
void ep_instances(int mesh,const float *matrices,int count,uint32_t color){if(mesh<0||mesh>=mesh_count||count<1||count>30000)return;Matrix *m=MemAlloc(count*sizeof(Matrix));for(int i=0;i<count;i++){const float *p=matrices+i*16;m[i]=(Matrix){p[0],p[4],p[8],p[12],p[1],p[5],p[9],p[13],p[2],p[6],p[10],p[14],p[3],p[7],p[11],p[15]};}SetShaderValue(lit,GetShaderLocation(lit,"style"),&render_style,SHADER_UNIFORM_INT);material.maps[MATERIAL_MAP_DIFFUSE].color=rgba(color);DrawMeshInstanced(meshes[mesh],material,m,count);MemFree(m);}
void ep_sphere(const float *p,float r,uint32_t c){DrawSphere((Vector3){p[0],p[1],p[2]},r,rgba(c));}
void ep_text(float x,float y,float size,const char *text,uint32_t color){DrawTextEx(font,text,(Vector2){x,y},size,1,rgba(color));}
void ep_rect(float x,float y,float w,float h,uint32_t c){DrawRectangleRec((Rectangle){x,y,w,h},rgba(c));}
static Vector2 window_position;static int window_width,window_height,window_maximized;
int ep_fullscreen(void){if(IsWindowFullscreen()){ToggleFullscreen();RestoreWindow();if(window_width>0&&window_height>0){SetWindowSize(window_width,window_height);SetWindowPosition((int)window_position.x,(int)window_position.y);}if(window_maximized)MaximizeWindow();}else{window_position=GetWindowPosition();window_width=GetScreenWidth();window_height=GetScreenHeight();window_maximized=IsWindowMaximized();int monitor=GetCurrentMonitor();SetWindowSize(GetMonitorWidth(monitor),GetMonitorHeight(monitor));ToggleFullscreen();}return IsWindowFullscreen();}
void ep_capture(const char *path){Image image=LoadImageFromScreen();ExportImage(image,path);UnloadImage(image);}
int ep_thumbnail(unsigned char *bytes,int capacity){Image image=LoadImageFromScreen();if(!image.data)return 0;ImageResize(&image,480,270);int size=0;unsigned char *data=ExportImageToMemory(image,".png",&size);int result=0;if(data&&size>0&&size<=capacity){memcpy(bytes,data,(size_t)size);result=size;}if(data)MemFree(data);UnloadImage(image);return result;}
void ep_selected(const float *p,const float *s){DrawCubeWiresV((Vector3){p[0],p[1],p[2]},(Vector3){s[0]+.04f,s[1]+.04f,s[2]+.04f},(Color){255,218,68,255});}
void ep_open(const char *url){if(strncmp(url,"https://epikblox-website.justusguy421.workers.dev/",strlen("https://epikblox-website.justusguy421.workers.dev/"))==0||strncmp(url,"https://discord.com/oauth2/authorize?",strlen("https://discord.com/oauth2/authorize?"))==0)OpenURL(url);}
#ifndef _WIN32
int ep_pick_file(char *output,int capacity){(void)output;(void)capacity;return 0;}
int ep_cursor_test(void){return 1;}
int ep_secret_save(const char *path,const unsigned char *data,int size){(void)path;(void)data;(void)size;return 0;}
int ep_secret_load(const char *path,unsigned char *data,int capacity){(void)path;(void)data;(void)capacity;return 0;}
#endif
void ep_style(int style){render_style=style;}
void ep_sky(const float *p,const float *target,int night){Vector3 eye={p[0],p[1],p[2]},look={target[0],target[1],target[2]};Vector3 forward=Vector3Normalize(Vector3Subtract(look,eye));Vector3 right=Vector3Normalize(Vector3CrossProduct(forward,(Vector3){0,1,0}));Vector3 up=Vector3CrossProduct(right,forward);Vector2 screen={(float)GetRenderWidth(),(float)GetRenderHeight()};SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"forward"),&forward,SHADER_UNIFORM_VEC3);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"right"),&right,SHADER_UNIFORM_VEC3);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"up"),&up,SHADER_UNIFORM_VEC3);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"screen"),&screen,SHADER_UNIFORM_VEC2);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"night"),&night,SHADER_UNIFORM_INT);SetShaderValue(lit,GetShaderLocation(lit,"eye"),p,SHADER_UNIFORM_VEC3);SetShaderValue(lit,GetShaderLocation(lit,"night"),&night,SHADER_UNIFORM_INT);BeginShaderMode(sky_shader);Texture2D sky=night?sky_night:sky_day;DrawTexturePro(sky,(Rectangle){0,0,(float)sky.width,(float)sky.height},(Rectangle){0,0,(float)GetScreenWidth(),(float)GetScreenHeight()},(Vector2){0,0},0,WHITE);EndShaderMode();}

Mesh *ep_mesh_data(int id){return id>=0&&id<mesh_count?&meshes[id]:NULL;}
void ep_skin_draw(int mesh,const float *matrix,unsigned int tint,int part,int flags,Texture2D face,Texture2D top,Texture2D bottom,Texture2D tshirt){
 if(mesh<0||mesh>=mesh_count)return;MaterialMap saved[4];int maps[4]={MATERIAL_MAP_DIFFUSE,MATERIAL_MAP_SPECULAR,MATERIAL_MAP_NORMAL,MATERIAL_MAP_ROUGHNESS};Texture2D textures[4]={face,top,bottom,tshirt};
 for(int i=0;i<4;i++){saved[i]=material.maps[maps[i]];material.maps[maps[i]].texture=textures[i];}
 BoundingBox bounds=GetMeshBoundingBox(meshes[mesh]);Vector3 extent=Vector3Subtract(bounds.max,bounds.min);
 SetShaderValue(lit,GetShaderLocation(lit,"bodyMin"),&bounds.min,SHADER_UNIFORM_VEC3);SetShaderValue(lit,GetShaderLocation(lit,"bodySize"),&extent,SHADER_UNIFORM_VEC3);SetShaderValue(lit,GetShaderLocation(lit,"bodyPart"),&part,SHADER_UNIFORM_INT);SetShaderValue(lit,GetShaderLocation(lit,"apparel"),&flags,SHADER_UNIFORM_INT);
 int previous=render_style;render_style=3;ep_instances(mesh,matrix,1,tint);render_style=previous;for(int i=0;i<4;i++)material.maps[maps[i]]=saved[i];
}
