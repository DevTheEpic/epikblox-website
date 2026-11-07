#include "platform.h"
#include "raylib.h"
#include "raymath.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#define MAX_MESHES 1024
static Mesh meshes[MAX_MESHES]; static int mesh_count, edit_id;
static Shader lit,sky_shader;static Texture2D sky_day,sky_night;static int render_style;static Material material; static Font font; static int font_owned;
static int ui_dark;static int mouse_mode; static Vector2 anchor;
static Color rgba(uint32_t c) {return (Color){c>>24,(c>>16)&255,(c>>8)&255,c&255};}
static const char *vertex_shader = "#version 330\nin vec3 vertexPosition;in vec2 vertexTexCoord;in vec3 vertexNormal;in vec4 vertexColor;in mat4 instanceTransform;uniform mat4 mvp;out vec2 uv;out vec3 normal;out vec3 world;out vec3 local;out vec3 localNormal;out vec4 color;void main(){vec4 p=instanceTransform*vec4(vertexPosition,1);world=p.xyz;vec3 extent=vec3(length(instanceTransform[0].xyz),length(instanceTransform[1].xyz),length(instanceTransform[2].xyz));local=vertexPosition*extent;localNormal=vertexNormal;uv=vertexTexCoord;color=vertexColor;normal=normalize(mat3(instanceTransform)*(vertexNormal/max(extent*extent,vec3(0.00001))));gl_Position=mvp*p;}";
static const char *fragment_shader = "#version 330\nin vec2 uv;in vec3 normal;in vec3 world;in vec3 local;in vec3 localNormal;in vec4 color;uniform sampler2D texture0;uniform sampler2D grass;uniform sampler2D rock;uniform sampler2D sand;uniform vec4 colDiffuse;uniform int style;uniform vec3 eye;uniform int night;out vec4 finalColor;void main(){vec3 n=normalize(normal);vec3 c=colDiffuse.rgb;if(style==0)c*=color.rgb;if(style==1&&abs(localNormal.y)>0.9){vec2 tile=vec2(fract(local.x/2.+.5),(localNormal.y>0.?0.:.1)+fract(local.z/4.+.5)*.1);c*=texture(texture0,tile).rgb*2.;}if(style==2){vec2 tile=world.xz/12.;c=texture(grass,tile).rgb*color.r+texture(sand,tile).rgb*color.g+texture(rock,tile).rgb*color.b;}float diffuse=max(dot(n,normalize(vec3(-.5,.69,.45))),0.);c*=night==1?(.24+.2*diffuse):(.66+.34*diffuse);float fog=smoothstep(450.,1400.,distance(world,eye));c=mix(c,night==1?vec3(.04,.06,.15):vec3(.66,.8,.91),fog);finalColor=vec4(c,colDiffuse.a);}";
static const char *sky_fragment = "#version 330\nuniform sampler2D texture0;uniform vec3 forward;uniform vec3 right;uniform vec3 up;uniform vec2 screen;uniform int night;out vec4 finalColor;vec2 atlas(vec3 d){vec3 a=abs(d);vec2 f,c;if(a.x>=a.y&&a.x>=a.z){if(d.x>0.){f=vec2(-d.z,-d.y)/a.x;c=vec2(3,1);}else{f=vec2(d.z,-d.y)/a.x;c=vec2(1,1);}}else if(a.y>=a.z){if(d.y>0.){f=vec2(d.x,d.z)/a.y;c=vec2(2,0);}else{f=vec2(d.x,-d.z)/a.y;c=vec2(2,2);}}else{if(d.z>0.){f=vec2(d.x,-d.y)/a.z;c=vec2(2,1);}else{f=vec2(-d.x,-d.y)/a.z;c=vec2(0,1);}}return(c+clamp(f*.5+.5,vec2(.002),vec2(.998)))/vec2(4,3);}void main(){vec2 uv=gl_FragCoord.xy/screen*2.-1.;vec3 d=normalize(forward+right*uv.x*(screen.x/screen.y)*.63707026+up*uv.y*.63707026);vec3 c=texture(texture0,atlas(d)).rgb;if(night==0)c=mix(c,vec3(1,.93,.73),smoothstep(.9955,.996,dot(d,normalize(vec3(-.5,.69,.45)))));finalColor=vec4(c,1);}";
static int store_mesh(Mesh mesh){if(mesh_count>=MAX_MESHES){UnloadMesh(mesh);return -1;}meshes[mesh_count]=mesh;return mesh_count++;}
int ep_init(const char *assets,int width,int height,int hidden){
 SetTraceLogLevel(LOG_WARNING);SetConfigFlags(FLAG_WINDOW_RESIZABLE|FLAG_MSAA_4X_HINT|(hidden?FLAG_WINDOW_HIDDEN:0));
 InitWindow(width,height,"EpikBlox");if(!IsWindowReady())return 0;SetWindowMinSize(800,600);SetExitKey(KEY_NULL);SetTargetFPS(120);
 char path[4096];snprintf(path,sizeof(path),"%s/app-icon.png",assets);if(FileExists(path)){Image icon=LoadImage(path);SetWindowIcon(icon);UnloadImage(icon);}
 font=GetFontDefault();snprintf(path,sizeof(path),"%s/font.ttf",assets);if(FileExists(path)){font=LoadFontEx(path,40,NULL,0);font_owned=font.texture.id>0;SetTextureFilter(font.texture,TEXTURE_FILTER_BILINEAR);}
 lit=LoadShaderFromMemory(vertex_shader,fragment_shader);lit.locs[SHADER_LOC_MATRIX_MODEL]=GetShaderLocationAttrib(lit,"instanceTransform");
 if(lit.locs[SHADER_LOC_MATRIX_MODEL]<0){CloseWindow();return 0;}
 material=LoadMaterialDefault();material.shader=lit;
 const char *names[]={"surfaces.png","grass.png","rock.png","sand.png"};int maps[]={MATERIAL_MAP_DIFFUSE,MATERIAL_MAP_SPECULAR,MATERIAL_MAP_NORMAL,MATERIAL_MAP_ROUGHNESS};int locs[]={SHADER_LOC_MAP_DIFFUSE,SHADER_LOC_MAP_SPECULAR,SHADER_LOC_MAP_NORMAL,SHADER_LOC_MAP_ROUGHNESS};const char *uniforms[]={"texture0","grass","rock","sand"};for(int i=0;i<4;i++){snprintf(path,sizeof(path),"%s/%s",assets,names[i]);material.maps[maps[i]].texture=LoadTexture(path);SetTextureWrap(material.maps[maps[i]].texture,TEXTURE_WRAP_REPEAT);lit.locs[locs[i]]=GetShaderLocation(lit,uniforms[i]);}
 sky_shader=LoadShaderFromMemory(NULL,sky_fragment);if(GetShaderLocation(sky_shader,"forward")<0){CloseWindow();return 0;}snprintf(path,sizeof(path),"%s/day-sky.png",assets);sky_day=LoadTexture(path);snprintf(path,sizeof(path),"%s/night-sky.png",assets);sky_night=LoadTexture(path);

 store_mesh(GenMeshSphere(.5f,12,16));store_mesh(GenMeshCube(1,1,1));
 Mesh cylinder=GenMeshCylinder(.5f,1,24);for(int i=0;i<cylinder.vertexCount;i++){float x=cylinder.vertices[i*3],y=cylinder.vertices[i*3+1]-.5f; cylinder.vertices[i*3]=y;cylinder.vertices[i*3+1]=-x;float nx=cylinder.normals[i*3],ny=cylinder.normals[i*3+1];cylinder.normals[i*3]=ny;cylinder.normals[i*3+1]=-nx;}
 UpdateMeshBuffer(cylinder,0,cylinder.vertices,cylinder.vertexCount*3*sizeof(float),0);UpdateMeshBuffer(cylinder,2,cylinder.normals,cylinder.vertexCount*3*sizeof(float),0);store_mesh(cylinder);
 cylinder=GenMeshCylinder(.5f,1,24);for(int i=0;i<cylinder.vertexCount;i++)cylinder.vertices[i*3+1]-=.5f;UpdateMeshBuffer(cylinder,0,cylinder.vertices,cylinder.vertexCount*3*sizeof(float),0);store_mesh(cylinder);
#ifdef _WIN32
 ep_win_init(GetWindowHandle());
#endif
 return 1;
}
void ep_reset_scene(void){for(int i=4;i<mesh_count;i++)UnloadMesh(meshes[i]);mesh_count=4;}
void ep_close(void){ep_mouse_mode(0);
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
void ep_poll(EpFrame *f){memset(f,0,sizeof(*f));f->dt=GetFrameTime();f->width=GetScreenWidth();f->height=GetScreenHeight();f->focused=IsWindowFocused()&&!IsWindowMinimized();f->close=WindowShouldClose();Vector2 m=GetMousePosition();f->mouse_x=m.x;f->mouse_y=m.y;f->wheel=GetMouseWheelMove();f->left=IsMouseButtonPressed(MOUSE_BUTTON_LEFT);f->right=IsMouseButtonDown(MOUSE_BUTTON_RIGHT);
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
void ep_world(const float *eye,const float *target){Camera3D c={.position={eye[0],eye[1],eye[2]},.target={target[0],target[1],target[2]},.up={0,1,0},.fovy=65,.projection=CAMERA_PERSPECTIVE};BeginMode3D(c);}
void ep_world_end(void){EndMode3D();}
int ep_mesh(const float *v,int count){if(count<3||count>60000||count%3)return -1;Mesh m={0};m.vertexCount=count;m.triangleCount=count/3;m.vertices=MemAlloc(count*3*sizeof(float));m.normals=MemAlloc(count*3*sizeof(float));m.texcoords=MemAlloc(count*2*sizeof(float));m.colors=MemAlloc(count*4);for(int i=0;i<count;i++){memcpy(m.vertices+i*3,v+i*21,12);memcpy(m.normals+i*3,v+i*21+3,12);memcpy(m.texcoords+i*2,v+i*21+6,8);int colored=fabsf(v[i*21+18])+fabsf(v[i*21+19])+fabsf(v[i*21+20])>0.0001f;for(int k=0;k<3;k++)m.colors[i*4+k]=colored?(unsigned char)(fminf(1,fmaxf(0,v[i*21+18+k]))*255):255;m.colors[i*4+3]=255;}UploadMesh(&m,false);return store_mesh(m);}
int ep_ept(const char *path){FILE *file=fopen(path,"rb");if(!file)return -1;unsigned char header[8];if(fread(header,1,8,file)!=8||memcmp(header,"EPT1",4)){fclose(file);return -1;}uint32_t n=header[4]|header[5]<<8|header[6]<<16|header[7]<<24;if(n>60000||n<3||n%3){fclose(file);return -1;}float *v=malloc(n*84);if(!v){fclose(file);return -1;}int result=-1;if(fread(v,84,n,file)==n)result=ep_mesh(v,n);free(v);fclose(file);return result;}
void ep_instances(int mesh,const float *matrices,int count,uint32_t color){if(mesh<0||mesh>=mesh_count||count<1||count>30000)return;Matrix *m=MemAlloc(count*sizeof(Matrix));for(int i=0;i<count;i++){const float *p=matrices+i*16;m[i]=(Matrix){p[0],p[4],p[8],p[12],p[1],p[5],p[9],p[13],p[2],p[6],p[10],p[14],p[3],p[7],p[11],p[15]};}SetShaderValue(lit,GetShaderLocation(lit,"style"),&render_style,SHADER_UNIFORM_INT);material.maps[MATERIAL_MAP_DIFFUSE].color=rgba(color);DrawMeshInstanced(meshes[mesh],material,m,count);MemFree(m);}
void ep_sphere(const float *p,float r,uint32_t c){DrawSphere((Vector3){p[0],p[1],p[2]},r,rgba(c));}
void ep_text(float x,float y,float size,const char *text,uint32_t color){DrawTextEx(font,text,(Vector2){x,y},size,1,rgba(color));}
void ep_rect(float x,float y,float w,float h,uint32_t c){DrawRectangleRec((Rectangle){x,y,w,h},rgba(c));}
int ep_button(int id,float x,float y,float w,float h,const char *text,int enabled){(void)id;Rectangle r={x,y,w,h};int hover=enabled&&CheckCollisionPointRec(GetMousePosition(),r);DrawRectangleRec(r,enabled?(hover?(ui_dark?(Color){218,218,218,255}:(Color){50,50,50,255}):(ui_dark?WHITE:(Color){17,17,17,255})):(Color){58,62,69,255});Vector2 size=MeasureTextEx(font,text,20,1);DrawTextEx(font,text,(Vector2){x+(w-size.x)/2,y+(h-size.y)/2},20,1,enabled?(ui_dark?BLACK:WHITE):GRAY);return hover&&IsMouseButtonPressed(MOUSE_BUTTON_LEFT);}
int ep_textbox(int id,float x,float y,float w,float h,char *text,int capacity,int secret){Rectangle r={x,y,w,h};if(IsMouseButtonPressed(MOUSE_BUTTON_LEFT)&&CheckCollisionPointRec(GetMousePosition(),r))edit_id=id;int active=edit_id==id;int len=(int)strlen(text);if(active){int c;while((c=GetCharPressed())>0){if(c>=32&&c!=127){char bytes[5]={0};int n=0;const char *utf=CodepointToUTF8(c,&n);if(n>0&&len+n<capacity){memcpy(bytes,utf,n);memcpy(text+len,bytes,n);len+=n;text[len]=0;}}}if(IsKeyPressed(KEY_BACKSPACE)&&len){do{len--;}while(len>0&&((unsigned char)text[len]&0xc0)==0x80);text[len]=0;}}
 DrawRectangleRec(r,ui_dark?(Color){16,16,16,255}:WHITE);DrawRectangleLinesEx(r,1,active?(ui_dark?WHITE:BLACK):(ui_dark?(Color){59,59,59,255}:(Color){211,211,211,255}));char masked[513];const char *draw=text;if(secret){int n=len<512?len:512;memset(masked,'*',n);masked[n]=0;draw=masked;}BeginScissorMode((int)x+10,(int)y,(int)w-20,(int)h);DrawTextEx(font,draw,(Vector2){x+10,y+(h-21)/2},21,1,ui_dark?WHITE:(Color){17,17,17,255});EndScissorMode();return active;}
void ep_focus(int id){edit_id=id;while(GetCharPressed()>0){}}
void ep_fullscreen(void){if(IsWindowFullscreen()){ToggleFullscreen();SetWindowSize(1100,760);}else{int m=GetCurrentMonitor();SetWindowSize(GetMonitorWidth(m),GetMonitorHeight(m));ToggleFullscreen();}}
void ep_capture(const char *path){Image image=LoadImageFromScreen();ExportImage(image,path);UnloadImage(image);}
void ep_open(const char *url){if(strncmp(url,"https://epikblox-website.justusguy421.workers.dev/",strlen("https://epikblox-website.justusguy421.workers.dev/"))==0)OpenURL(url);}
#ifndef _WIN32
int ep_cursor_test(void){return 1;}
int ep_secret_save(const char *path,const unsigned char *data,int size){(void)path;(void)data;(void)size;return 0;}
int ep_secret_load(const char *path,unsigned char *data,int capacity){(void)path;(void)data;(void)capacity;return 0;}
#endif
static Texture2D ui_images[64];static char ui_image_paths[64][4096];static int ui_image_count;
void ep_ui_theme(int dark){ui_dark=dark;}
int ep_link(int id,float x,float y,float w,float h,const char *label){(void)id;Rectangle r={x,y,w,h};int hover=CheckCollisionPointRec(GetMousePosition(),r);if(hover)DrawRectangleRec(r,ui_dark?(Color){38,38,38,255}:(Color){238,238,238,255});Vector2 size=MeasureTextEx(font,label,18,1);DrawTextEx(font,label,(Vector2){x+(w-size.x)/2,y+(h-size.y)/2},18,1,ui_dark?(Color){245,245,245,255}:(Color){17,17,17,255});return hover&&IsMouseButtonPressed(MOUSE_BUTTON_LEFT);}
void ep_image(const char *path,float x,float y,float width,float height,uint32_t tint){int index=-1;for(int i=0;i<ui_image_count;i++)if(!strcmp(path,ui_image_paths[i])){index=i;break;}if(index<0&&ui_image_count<64){index=ui_image_count++;snprintf(ui_image_paths[index],4096,"%s",path);if(strstr(path,"logo.png")){Image logo=LoadImage(path);Color *pixels=LoadImageColors(logo);if(pixels){for(int i=0;i<logo.width*logo.height;i++){pixels[i].r=255;pixels[i].g=255;pixels[i].b=255;}Image converted={pixels,logo.width,logo.height,1,PIXELFORMAT_UNCOMPRESSED_R8G8B8A8};ui_images[index]=LoadTextureFromImage(converted);UnloadImageColors(pixels);}UnloadImage(logo);}else ui_images[index]=LoadTexture(path);}if(index>=0&&ui_images[index].id){Texture2D t=ui_images[index];DrawTexturePro(t,(Rectangle){0,0,(float)t.width,(float)t.height},(Rectangle){x,y,width,height},(Vector2){0,0},0,rgba(tint));}}

void ep_label(float x,float y,float size,float width,const char *label,uint32_t color){char line[512];size_t length=strlen(label),start=0;for(int row=0;row<2&&start<length;row++){size_t end=start,last_space=start;while(end<length&&end-start<sizeof(line)-1){size_t next=end+1;while(next<length&&((unsigned char)label[next]&0xc0)==0x80)next++;memcpy(line,label+start,next-start);line[next-start]=0;if(MeasureTextEx(font,line,size,1).x>width)break;if(label[end]==' ')last_space=end;end=next;}if(end<length&&last_space>start)end=last_space;if(end==start)break;memcpy(line,label+start,end-start);line[end-start]=0;DrawTextEx(font,line,(Vector2){x,y+row*(size+1)},size,1,rgba(color));start=end;while(start<length&&label[start]==' ')start++;}}

void ep_style(int style){render_style=style;}
void ep_sky(const float *p,const float *target,int night){Vector3 eye={p[0],p[1],p[2]},look={target[0],target[1],target[2]};Vector3 forward=Vector3Normalize(Vector3Subtract(look,eye));Vector3 right=Vector3Normalize(Vector3CrossProduct(forward,(Vector3){0,1,0}));Vector3 up=Vector3CrossProduct(right,forward);Vector2 screen={(float)GetScreenWidth(),(float)GetScreenHeight()};SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"forward"),&forward,SHADER_UNIFORM_VEC3);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"right"),&right,SHADER_UNIFORM_VEC3);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"up"),&up,SHADER_UNIFORM_VEC3);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"screen"),&screen,SHADER_UNIFORM_VEC2);SetShaderValue(sky_shader,GetShaderLocation(sky_shader,"night"),&night,SHADER_UNIFORM_INT);SetShaderValue(lit,GetShaderLocation(lit,"eye"),p,SHADER_UNIFORM_VEC3);SetShaderValue(lit,GetShaderLocation(lit,"night"),&night,SHADER_UNIFORM_INT);BeginShaderMode(sky_shader);Texture2D sky=night?sky_night:sky_day;DrawTexturePro(sky,(Rectangle){0,0,(float)sky.width,(float)sky.height},(Rectangle){0,0,screen.x,screen.y},(Vector2){0,0},0,WHITE);EndShaderMode();}
