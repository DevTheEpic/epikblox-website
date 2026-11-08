#include "paired_gl.h"
#include "input_edges.h"
#include "platform.h"
#include "ep_diagnostics.h"
#include "world_water.h"
#include "place_lighting.h"
#include "terrain_view.h"
#include "world-effects.h"
#include "raylib.h"
#include "raymath.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#define MAX_MESHES 1024
static BoundingBox mesh_bounds[MAX_MESHES];
static Matrix *instance_buffer;
static int instance_capacity;
static Mesh meshes[MAX_MESHES]; static int mesh_count;static unsigned int scene_epoch;
static Shader lit,sky_shader;static Texture2D sky_day,sky_night;static int render_style;static Material material; static Font font; static int font_owned;
static Texture2D sun_mask,moon_disc;
static struct { int eye, sun, daylight, underwater, waterFog, waterFogRange, style, singleDraw, bodyMin, bodySize, bodyPart, apparel; } world_uniforms;
static struct { int forward, right, up, screen, sun, nightAmount, underwater, waterFog, nightSky, sunMask, moonDisc; } sky_uniforms;

static float night_amount = -1.0f;
void ep_reset_sky_adaptation(void){night_amount=-1.f;}
static int mouse_mode; static Vector2 anchor;
static Color rgba(uint32_t c) {return (Color){c>>24,(c>>16)&255,(c>>8)&255,c&255};}
static const char *vertex_shader =
    "#version 330\n"
    "in vec3 vertexPosition,vertexNormal;\n"
    "in vec2 vertexTexCoord;\n"
    "in vec4 vertexColor;\n"
    "in mat4 instanceTransform;\n"
    "uniform mat4 mvp,matModel;\n"
    "uniform int singleDraw;\n"
    "uniform vec3 bodyMin,bodySize;\n"
    "out vec3 bodyPoint,normal,world,localNormal,tangent,bitangent;\n"
    "out vec2 surfaceUV,uv;\n"
    "out vec4 color;\n"
    "flat out int faceIndex;\n"
    "void main(){\n"
    "    mat4 transform=singleDraw!=0?matModel:instanceTransform;\n"
    "    vec4 p=transform*vec4(vertexPosition,1.);\n"
    "    world=p.xyz;\n"
    "    vec3 extent=vec3(length(transform[0].xyz),length(transform[1].xyz),length(transform[2].xyz));\n"
    "    vec3 local=vertexPosition*extent;\n"
    "    bodyPoint=(vertexPosition-bodyMin)/max(bodySize,vec3(.00001))-.5;\n"
    "    localNormal=vertexNormal;\n"
    "    normal=normalize(mat3(transform)*(vertexNormal/max(extent*extent,vec3(.00001))));\n"
    "    vec3 axisX=normalize(transform[0].xyz),axisY=normalize(transform[1].xyz),axisZ=normalize(transform[2].xyz);\n"
    "    // map.js face order: +X, -X, +Y, -Y, +Z, -Z. One atlas strip covers 2 by 4 studs.\n"
    "    if(abs(vertexNormal.x)>.9){\n"
    "        faceIndex=vertexNormal.x>0.?0:1;\n"
    "        tangent=faceIndex==0?-axisZ:axisZ; bitangent=axisY;\n"
    "        surfaceUV=vec2((faceIndex==0?-local.z:local.z)+extent.z*.5,local.y+extent.y*.5);\n"
    "    }else if(abs(vertexNormal.y)>.9){\n"
    "        faceIndex=vertexNormal.y>0.?2:3;\n"
    "        tangent=axisX; bitangent=faceIndex==2?-axisZ:axisZ;\n"
    "        surfaceUV=vec2(local.x+extent.x*.5,(faceIndex==2?-local.z:local.z)+extent.z*.5);\n"
    "    }else{\n"
    "        faceIndex=vertexNormal.z>0.?4:5;\n"
    "        tangent=faceIndex==4?axisX:-axisX; bitangent=axisY;\n"
    "        surfaceUV=vec2((faceIndex==4?local.x:-local.x)+extent.x*.5,local.y+extent.y*.5);\n"
    "    }\n"
    "    surfaceUV/=vec2(2.,4.);\n"
    "    uv=vertexTexCoord; color=vertexColor; gl_Position=mvp*(singleDraw!=0?vec4(vertexPosition,1.):p);\n"
    "}\n";
static const char *fragment_shader =
    "#version 330\n"
    "in vec2 uv,surfaceUV;\n"
    "in vec3 normal,world,localNormal,tangent,bitangent,bodyPoint;\n"
    "in vec4 color;\n"
    "flat in int faceIndex;\n"
    "uniform sampler2D texture0,grass,rock,sand;\n"
    "uniform vec4 colDiffuse;\n"
    "uniform int style,bodyPart,apparel,underwater;\n"
    "uniform float daylight;\n"
    "uniform vec3 eye,sun,waterFog;\n"
    "uniform vec2 waterFogRange;\n"
#include "place_lighting.glsl.inc"
    "out vec4 finalColor;\n"
    "vec4 cloth(sampler2D tex,vec3 p,vec3 n){vec3 a=abs(n);int face=0;vec2 uv=p.xy+.5;if(a.z>=a.x&&a.z>=a.y){if(n.z<0.){face=1;uv.x=.5-p.x;}}else if(a.x>=a.y){if(n.x<0.){face=2;uv.x=p.z+.5;}else{face=3;uv.x=.5-p.z;}}else if(n.y>0.){face=4;uv.y=.5-p.z;}else{face=5;uv.y=p.z+.5;}vec4 r;if(bodyPart==1){vec4 rs[6]=vec4[6](vec4(231,74,128,128),vec4(427,74,128,128),vec4(165,74,64,128),vec4(361,74,64,128),vec4(231,8,128,64),vec4(231,204,128,64));r=rs[face];}else if(bodyPart==2||bodyPart==4){vec4 rs[6]=vec4[6](vec4(217,355,64,128),vec4(85,355,64,128),vec4(151,355,64,128),vec4(19,355,64,128),vec4(217,289,64,64),vec4(217,485,64,64));r=rs[face];}else{vec4 rs[6]=vec4[6](vec4(308,355,64,128),vec4(440,355,64,128),vec4(506,355,64,128),vec4(374,355,64,128),vec4(308,289,64,64),vec4(308,485,64,64));r=rs[face];}vec2 footprint=max(abs(dFdx(p.xy)),abs(dFdy(p.xy)));float lod=clamp(log2(max(1.,max(footprint.x*r.z,footprint.y*r.w))),0.,3.);float inset=1.5+exp2(lod);uv=clamp(uv,0.,1.);return textureLod(tex,(r.xy+inset+vec2(uv.x,1.-uv.y)*(r.zw-2.*inset))/vec2(585.,559.),lod);}\n"
    "\n"
    "void main(){\n"
    "    float opacity=colDiffuse.a; vec3 n=normalize(normal),c=colDiffuse.rgb;\n"
    "    if(style==0)c*=color.rgb;\n"
    "    if(style==4){vec4 texel=texture(texture0,uv); opacity*=texel.a;if(opacity<.01)discard; c*=texel.rgb*color.rgb;}\n"
    "    vec3 lightDir=sun.y>=0.?sun:-sun;\n"
    "    float vis=visibility(0,world,n,lightDir); float shade=1.-vis;\n"
    "    int surface=0;\n"
    "    if(style>=16)surface=((style-16)>>(2*faceIndex))&3;\n"
    "    else if(style==1)surface=faceIndex==2?1:faceIndex==3?2:0;\n"
    "    if(surface==1||surface==2){\n"
    "        // Match CanvasTexture's vertical flip within each cropped atlas band.\n"
    "        vec2 uv=vec2(surfaceUV.x,-surfaceUV.y);\n"
    "        vec2 dx=dFdx(uv),dy=dFdy(uv);\n"
    "        float detail=1.-smoothstep(.10,.42,max(length(dx),length(dy)));\n"
    "        float guard=min(.22,max(5./float(textureSize(texture0,0).y),.5*max(abs(dx.y),abs(dy.y))));\n"
    "        vec2 tile=vec2(fract(uv.x),(float(surface-1)+clamp(fract(uv.y),guard,1.-guard))*.1);\n"
    "        dx.y*=.1;dy.y*=.1;\n"
    "        c*=mix(vec3(1.),textureGrad(texture0,tile,dx,dy).rgb*2.,detail);\n"
    "        float reliefWeight=detail*smoothstep(.15,.5,vis)*smoothstep(.10,.22,daylight);\n"
    "        if(lightQuality>0 && reliefWeight>.01 && dot(n,lightDir)>.02){\n"
    "        vec3 relief=textureGrad(texture0,tile+vec2(0.,.5),dx,dy).rgb*2.-1.;\n"
    "        vec3 bumped=normalize(normalize(tangent)*relief.x+normalize(bitangent)*relief.y+n*relief.z);\n"
    "        n=normalize(mix(n,bumped,reliefWeight));}\n"
    "    }\n"
    "    if(style==2){\n"
    "        vec2 tile=world.xz/12.;\n"
    "        c=texture(grass,tile).rgb*color.r+texture(sand,tile).rgb*color.g+texture(rock,tile).rgb*color.b;\n"
    "    }\n"
    "if(style==3){vec3 p=bodyPoint;vec3 en=normalize(localNormal);vec4 ink;if((apparel&2)!=0&&(bodyPart==1||bodyPart>=4)){ink=cloth(rock,p,en);c=mix(c,ink.rgb,ink.a);}if((apparel&1)!=0&&(bodyPart==1||bodyPart==2||bodyPart==3)){ink=cloth(grass,p,en);c=mix(c,ink.rgb,ink.a);}if(en.z>.5&&p.z>.25){vec2 v=p.xy+vec2(.5);if(bodyPart==0){v=p.xy/vec2(.45,.9)+.5;if(all(greaterThanEqual(v,vec2(0)))&&all(lessThanEqual(v,vec2(1)))){ink=texture(texture0,vec2(v.x,1.-v.y));c=mix(c,ink.rgb,ink.a);}}else if(bodyPart==1){if((apparel&4)!=0){ink=texture(sand,vec2(v.x,1.-v.y));c=mix(c,ink.rgb,ink.a);}else if((apparel&3)==0){v=(p.xy-vec2(.12,.15))/vec2(.28,.18);if(all(greaterThanEqual(v,vec2(0)))&&all(lessThanEqual(v,vec2(1)))){ink=texture(texture0,vec2(v.x,1.-v.y));c=mix(c,ink.rgb,ink.a);}}}}}\n"
    "    c=illuminate(c,world,n,normalize(eye-world),lightDir,daylight,vis,materialFactors);\n"
    "    float distanceToEye=distance(world,eye);\n"
    "    if(underwater!=0)c=mix(c,waterFog,smoothstep(waterFogRange.x,waterFogRange.y,distanceToEye));\n"
    "    else c=mix(c,mix(vec3(.04,.06,.15),vec3(.66,.8,.91),daylight),smoothstep(450.,1400.,distanceToEye));\n"
    "    finalColor=vec4(c,opacity);\n"
    "}\n";
// The sky quad sits at the far clip plane. Opaque geometry already in the
// depth buffer masks the sky, including when drawing into the Studio viewport.
static const char *sky_vertex =
    "#version 330\n"
    "in vec3 vertexPosition;void main(){gl_Position=vec4(vertexPosition.xy*vec2(2.,-2.)+vec2(-1.,1.),1.,1.);}\n";
static const char *sky_fragment =
    "#version 330\n"
    "uniform sampler2D texture0,nightSky,sunMask,moonDisc;\n"
    "uniform vec3 forward,right,up,sun,waterFog;\n"
    "uniform vec2 screen;\n"
    "uniform float nightAmount;\n"
    "uniform int underwater;\n"
    "out vec4 finalColor;\n"
    "vec2 atlas(vec3 d){vec3 a=abs(d);vec2 f,c;if(a.x>=a.y&&a.x>=a.z){if(d.x>0.){f=vec2(-d.z,-d.y)/a.x;c=vec2(3,1);}else{f=vec2(d.z,-d.y)/a.x;c=vec2(1,1);}}else if(a.y>=a.z){if(d.y>0.){f=vec2(d.x,d.z)/a.y;c=vec2(2,0);}else{f=vec2(d.x,-d.z)/a.y;c=vec2(2,2);}}else{if(d.z>0.){f=vec2(d.x,-d.y)/a.z;c=vec2(2,1);}else{f=vec2(-d.x,-d.y)/a.z;c=vec2(0,1);}}return(c+clamp(f*.5+.5,vec2(.002),vec2(.998)))/vec2(4,3);}\n"
    "vec2 discUV(vec3 d,vec3 axis,float halfAngle){\n"
    "    vec3 side=normalize(cross(axis,vec3(0,1,0)));\n"
    "    vec3 top=cross(side,axis);\n"
    "    return .5+vec2(dot(d,side),-dot(d,top))/(2.*tan(halfAngle)*max(.001,dot(d,axis)));\n"
    "}\n"
    "bool inDisc(vec2 uv){return all(greaterThanEqual(uv,vec2(0)))&&all(lessThanEqual(uv,vec2(1)));}\n"
    "void main(){\n"
    "    if(underwater!=0){finalColor=vec4(waterFog,1);return;}\n"
    "    vec2 uv=gl_FragCoord.xy/screen*2.-1.;\n"
    "    vec3 d=normalize(forward+right*uv.x*(screen.x/screen.y)*.63707026+up*uv.y*.63707026);\n"
    "    vec2 tile=atlas(d);\n"
    "    vec3 sky=nightAmount>=1.?texture(nightSky,tile).rgb:texture(texture0,tile).rgb;if(nightAmount>0. && nightAmount<1.)sky=mix(sky,texture(nightSky,tile).rgb,nightAmount);\n"
    "    if(sun.y>-.05&&dot(d,sun)>.95){\n"
    "        vec2 disk=discUV(d,sun,radians(12.5));\n"
    "        if(inDisc(disk))sky=mix(sky,vec3(1.,.89,.63),smoothstep(.24,.6,texture(sunMask,disk).g*.88));\n"
    "    }\n"
    "    if(sun.y<.05&&dot(d,-sun)>.99){\n"
    "        vec2 disk=discUV(d,-sun,radians(4.));\n"
    "        if(inDisc(disk)){vec4 moon=texture(moonDisc,disk);sky=mix(sky,moon.rgb,moon.a);}\n"
    "    }\n"
    "    finalColor=vec4(sky,1);\n"
    "}\n";
static int store_mesh(Mesh mesh){if(mesh_count>=MAX_MESHES){UnloadMesh(mesh);return -1;}mesh_bounds[mesh_count]=GetMeshBoundingBox(mesh);meshes[mesh_count]=mesh;return mesh_count++;}
int ep_init(const char *assets,int width,int height,int hidden,int studio){
#ifdef _WIN32
 ep_win_prepare(studio);
#endif
 SetTraceLogLevel(LOG_WARNING);SetConfigFlags(FLAG_WINDOW_RESIZABLE|FLAG_WINDOW_HIGHDPI|FLAG_MSAA_4X_HINT|(hidden?FLAG_WINDOW_HIDDEN:0));
 InitWindow(width,height,studio ? "EpikBlox Studio" : "EpikBlox");if(!IsWindowReady())return 0;ep_input_edges_init();ep_render_probe_init();SetWindowMinSize(800,600);SetExitKey(KEY_NULL);SetTargetFPS(120);
 char path[4096];snprintf(path,sizeof(path),"%s/%s",assets,studio ? "studio/Studio.png" : "app-icon.png");if(FileExists(path)){Image icon=LoadImage(path);SetWindowIcon(icon);UnloadImage(icon);}
 font=GetFontDefault();snprintf(path,sizeof(path),"%s/font.ttf",assets);if(FileExists(path)){int points[1100],count=0;for(int cp=32;cp<592;cp++)points[count++]=cp;for(int cp=0x370;cp<0x500;cp++)points[count++]=cp;for(int cp=0x2010;cp<=0x2026;cp++)points[count++]=cp;font=LoadFontEx(path,40,points,count);font_owned=font.texture.id>0;SetTextureFilter(font.texture,TEXTURE_FILTER_BILINEAR);}
 ep_ui_init(&font);ep_ui_assets(assets);
 lit=LoadShaderFromMemory(vertex_shader,fragment_shader);
 world_uniforms.eye=GetShaderLocation(lit,"eye");
 world_uniforms.sun=GetShaderLocation(lit,"sun");
 world_uniforms.daylight=GetShaderLocation(lit,"daylight");
 world_uniforms.underwater=GetShaderLocation(lit,"underwater");
 world_uniforms.waterFog=GetShaderLocation(lit,"waterFog");
 world_uniforms.waterFogRange=GetShaderLocation(lit,"waterFogRange");
 world_uniforms.style=GetShaderLocation(lit,"style");

 world_uniforms.singleDraw=GetShaderLocation(lit,"singleDraw");
 world_uniforms.bodyMin=GetShaderLocation(lit,"bodyMin");
 world_uniforms.bodySize=GetShaderLocation(lit,"bodySize");
 world_uniforms.bodyPart=GetShaderLocation(lit,"bodyPart");
 world_uniforms.apparel=GetShaderLocation(lit,"apparel");

 if(!IsShaderValid(lit)||lit.locs[SHADER_LOC_VERTEX_INSTANCETRANSFORM]<0||lit.locs[SHADER_LOC_MATRIX_MODEL]<0||world_uniforms.style<0||world_uniforms.singleDraw<0){TraceLog(LOG_ERROR,"Native world shader failed to compile or link.");CloseWindow();return 0;}
 material=LoadMaterialDefault();material.shader=lit;
 const float preview_eye[]={0,4,12};
 ep_preview_light(preview_eye);
 const char *names[]={"surfaces.png","grass.png","rock.png","sand.png"};int maps[]={MATERIAL_MAP_DIFFUSE,MATERIAL_MAP_SPECULAR,MATERIAL_MAP_NORMAL,MATERIAL_MAP_ROUGHNESS};int locs[]={SHADER_LOC_MAP_DIFFUSE,SHADER_LOC_MAP_SPECULAR,SHADER_LOC_MAP_NORMAL,SHADER_LOC_MAP_ROUGHNESS};const char *uniforms[]={"texture0","grass","rock","sand"};for(int i=0;i<4;i++){snprintf(path,sizeof(path),"%s/%s",assets,names[i]);material.maps[maps[i]].texture=LoadTexture(path);GenTextureMipmaps(&material.maps[maps[i]].texture);SetTextureFilter(material.maps[maps[i]].texture,TEXTURE_FILTER_TRILINEAR);SetTextureFilter(material.maps[maps[i]].texture,TEXTURE_FILTER_ANISOTROPIC_8X);SetTextureWrap(material.maps[maps[i]].texture,TEXTURE_WRAP_REPEAT);lit.locs[locs[i]]=GetShaderLocation(lit,uniforms[i]);}
 sky_shader=LoadShaderFromMemory(sky_vertex,sky_fragment);
 sky_uniforms.forward=GetShaderLocation(sky_shader,"forward");
 sky_uniforms.right=GetShaderLocation(sky_shader,"right");
 sky_uniforms.up=GetShaderLocation(sky_shader,"up");
 sky_uniforms.screen=GetShaderLocation(sky_shader,"screen");
 sky_uniforms.sun=GetShaderLocation(sky_shader,"sun");
 sky_uniforms.nightAmount=GetShaderLocation(sky_shader,"nightAmount");
 sky_uniforms.underwater=GetShaderLocation(sky_shader,"underwater");
 sky_uniforms.waterFog=GetShaderLocation(sky_shader,"waterFog");
 sky_uniforms.nightSky=GetShaderLocation(sky_shader,"nightSky");
 sky_uniforms.sunMask=GetShaderLocation(sky_shader,"sunMask");
 sky_uniforms.moonDisc=GetShaderLocation(sky_shader,"moonDisc");
if(sky_uniforms.forward<0){TraceLog(LOG_ERROR,"Native sky shader failed to compile or link.");CloseWindow();return 0;}snprintf(path,sizeof(path),"%s/day-sky.png",assets);sky_day=LoadTexture(path);snprintf(path,sizeof(path),"%s/night-sky.png",assets);sky_night=LoadTexture(path);

 snprintf(path,sizeof(path),"%s/sun-mask.png",assets);
 sun_mask=LoadTexture(path);
 snprintf(path,sizeof(path),"%s/moon-disc.png",assets);
 moon_disc=LoadTexture(path);
 if(!sun_mask.id||!moon_disc.id||!ep_water_init(assets)){
     TraceLog(LOG_ERROR,"The native environment textures or water shader could not load.");
     ep_close();
     return 0;
 }
 SetTextureFilter(sun_mask,TEXTURE_FILTER_BILINEAR);
 SetTextureFilter(moon_disc,TEXTURE_FILTER_BILINEAR);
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
void ep_shadow_poses_begin(void);void ep_shadow_poses_end(void);
void ep_reset_scene(void){ep_shadow_poses_begin();ep_shadow_poses_end();ep_water_reset();night_amount=-1.0f;scene_epoch++;for(int i=4;i<mesh_count;i++)UnloadMesh(meshes[i]);mesh_count=4;}
void ep_close(void){
 ep_pair_gl_close();
 ep_input_edges_close();
 // Context loss is fatal to this process. Avoid deleting EpikBlox GPU names
 // through a different context; the operating system reclaims them on exit.
 if (!ep_render_ready()) {
     ep_avatar_abandon_context();
     ep_audio_close();
#ifdef _WIN32
     ep_win_close();
#endif
     ep_render_probe_close();
     return;
 }
 ep_render_probe_close();
 MemFree(instance_buffer);instance_buffer=NULL;instance_capacity=0;
ep_water_close();ep_world_effects_close();if(sun_mask.id)UnloadTexture(sun_mask);if(moon_disc.id)UnloadTexture(moon_disc);ep_mouse_mode(0);ep_ui_close();ep_audio_close();ep_avatar_close();
#ifdef _WIN32
 ep_win_close();
#endif
 for(int i=0;i<mesh_count;i++){UnloadMesh(meshes[i]);}mesh_count=0;material.maps[MATERIAL_MAP_EMISSION].texture=(Texture2D){0};ep_light_close();UnloadMaterial(material);UnloadShader(sky_shader);UnloadTexture(sky_day);UnloadTexture(sky_night);if(font_owned)UnloadFont(font);CloseWindow();}
void ep_mouse_mode(int mode){
#ifdef _WIN32
 ep_win_mouse(mode);
#else
 if(mode!=mouse_mode){if(mode){anchor=GetMousePosition();if(mode==2)anchor=(Vector2){GetScreenWidth()/2,GetScreenHeight()/2};}else SetMousePosition((int)anchor.x,(int)anchor.y);}
#endif
 mouse_mode=mode;}
void ep_poll(EpFrame *f){memset(f,0,sizeof(*f));f->dt=GetFrameTime();f->width=GetScreenWidth();f->height=GetScreenHeight();f->focused=IsWindowFocused()&&!IsWindowMinimized();f->close=WindowShouldClose();ep_diag_window(IsWindowMinimized(),f->focused,f->width,f->height);ep_input_edges_poll(f->focused);Vector2 point=ep_pointer_position();f->mouse_x=point.x;f->mouse_y=point.y;f->wheel=GetMouseWheelMove();f->left=ep_mouse_pressed(MOUSE_BUTTON_LEFT);f->right=IsMouseButtonDown(MOUSE_BUTTON_RIGHT);ep_ui_begin();
#ifdef _WIN32
 ep_win_poll(&f->dx,&f->dy,f->focused,f->right);
#else
 if(mouse_mode){Vector2 m=GetMousePosition();f->dx=m.x-anchor.x;f->dy=m.y-anchor.y;SetMousePosition((int)anchor.x,(int)anchor.y);}if(!f->focused||(mouse_mode==1&&!f->right))ep_mouse_mode(0);
#endif
 int move[]={KEY_W,KEY_S,KEY_A,KEY_D,KEY_SPACE,KEY_LEFT_CONTROL,KEY_LEFT,KEY_RIGHT,KEY_UP,KEY_DOWN};for(int i=0;i<10;i++)if(IsKeyDown(move[i]))f->keys|=1u<<i;
 int pressed[]={KEY_SPACE,KEY_ESCAPE,KEY_ENTER,KEY_TAB,KEY_SLASH,KEY_F10,KEY_F11,KEY_LEFT_SHIFT,KEY_R};for(int i=0;i<9;i++)if(ep_key_pressed(pressed[i]))f->pressed|=1u<<i;
 if(IsMouseButtonDown(MOUSE_BUTTON_LEFT)) f->keys|=1u<<10;
 for(int i=0;i<4;++i){if(ep_key_chord(KEY_ONE+i,EP_MOD_CONTROL)) f->pressed|=1u<<(24+i);}
 if(ep_key_pressed(KEY_F5)) f->pressed |= 1u << ((ep_key_mods(KEY_F5)&EP_MOD_SHIFT)?23:22);
 if(ep_key_pressed(KEY_I))f->pressed|=1u<<20;
 if(ep_key_pressed(KEY_O))f->pressed|=1u<<21;
 for(int i=0;i<10;i++)if(ep_key_pressed(i==9?KEY_ZERO:KEY_ONE+i))f->pressed|=1u<<(10+i);
}
void ep_begin(uint32_t color){
    ep_render_probe_begin();
    ep_avatar_upload_frame();
    BeginDrawing();
    ClearBackground(rgba(color));
}
void ep_end_flushed(void){
    ep_ui_finish_pointer();
    EndDrawing();
    ep_render_probe_presented();
}
void ep_end(void){
    ep_render_probe_flush();
    ep_end_flushed();
}
void *ep_window_handle(void){return GetWindowHandle();}
extern Matrix rlGetMatrixModelview(void);
extern Matrix rlGetMatrixProjection(void);
static Vector4 view_planes[6];
static bool sky_pending;

static void terrain_view_update(void) {
    Matrix m = MatrixMultiply(rlGetMatrixModelview(), rlGetMatrixProjection());
    // For each clip-space test (+/-x, +/-y, +/-z <= w), store the
    // corresponding inward-facing plane in world coordinates.
    Vector4 w = {m.m3, m.m7, m.m11, m.m15};
    Vector4 rows[3] = {{m.m0,m.m4,m.m8,m.m12}, {m.m1,m.m5,m.m9,m.m13}, {m.m2,m.m6,m.m10,m.m14}};
    for (int i = 0; i < 3; ++i) {
        view_planes[2*i] = Vector4Add(w, rows[i]);
        view_planes[2*i+1] = Vector4Subtract(w, rows[i]);
    }
}

void ep_view_planes(float *planes){memcpy(planes,view_planes,sizeof(view_planes));}

bool ep_terrain_visible(BoundingBox box) {
    for (int i = 0; i < 6; ++i) {
        Vector4 p = view_planes[i];
        float x = p.x >= 0 ? box.max.x : box.min.x;
        float y = p.y >= 0 ? box.max.y : box.min.y;
        float z = p.z >= 0 ? box.max.z : box.min.z;
        if (p.x*x + p.y*y + p.z*z + p.w < -0.01f) return false;
    }
    return true;
}
void ep_world(const float *eye,const float *target){ep_diag_stage(EP_DIAG_DRAW_WORLD);Camera3D c={.position={eye[0],eye[1],eye[2]},.target={target[0],target[1],target[2]},.up={0,1,0},.fovy=65,.projection=CAMERA_PERSPECTIVE};BeginMode3D(c);terrain_view_update();}
void ep_draw_sky(void);
void ep_world_end(void){ep_draw_sky();EndMode3D();ep_diag_stage(EP_DIAG_DRAW);}
int ep_mesh(const float *v,int count){if(count<3||count>60000||count%3)return -1;Mesh m={0};m.vertexCount=count;m.triangleCount=count/3;m.vertices=MemAlloc(count*3*sizeof(float));m.normals=MemAlloc(count*3*sizeof(float));m.texcoords=MemAlloc(count*2*sizeof(float));m.colors=MemAlloc(count*4);for(int i=0;i<count;i++){memcpy(m.vertices+i*3,v+i*21,12);memcpy(m.normals+i*3,v+i*21+3,12);memcpy(m.texcoords+i*2,v+i*21+6,8);int colored=fabsf(v[i*21+18])+fabsf(v[i*21+19])+fabsf(v[i*21+20])>0.0001f;for(int k=0;k<3;k++)m.colors[i*4+k]=colored?(unsigned char)(fminf(1,fmaxf(0,v[i*21+18+k]))*255):255;m.colors[i*4+3]=255;}UploadMesh(&m,false);return store_mesh(m);}
int ep_ept(const char *path){FILE *file=fopen(path,"rb");if(!file)return -1;unsigned char header[8];if(fread(header,1,8,file)!=8||memcmp(header,"EPT1",4)){fclose(file);return -1;}uint32_t n=header[4]|header[5]<<8|header[6]<<16|header[7]<<24;if(n>60000||n<3||n%3){fclose(file);return -1;}float *v=malloc(n*84);if(!v){fclose(file);return -1;}int result=-1;if(fread(v,84,n,file)==n)result=ep_mesh(v,n);free(v);fclose(file);return result;}
static Matrix world_matrix(const float *p) {
    return (Matrix){p[0],p[4],p[8],p[12],p[1],p[5],p[9],p[13],
                    p[2],p[6],p[10],p[14],p[3],p[7],p[11],p[15]};
}
void ep_instances(int mesh,const float *matrices,int count,uint32_t color) {
    if (!matrices || mesh<0 || mesh>=mesh_count || count<1 || count>30000) return;
    int single_draw=(count==1);
    Material *pass=ep_light_depth_material(single_draw);
    if(render_style==2 && !(pass?ep_shadow_bounds(mesh_bounds[mesh]):ep_terrain_visible(mesh_bounds[mesh])))return;
    if(!pass){ep_light_bind(&material);pass=&material;
    SetShaderValue(lit,world_uniforms.singleDraw,&single_draw,SHADER_UNIFORM_INT);
    SetShaderValue(lit,world_uniforms.style,&render_style,SHADER_UNIFORM_INT);
    material.maps[MATERIAL_MAP_DIFFUSE].color=rgba(color);
    }
    // raylib creates and deletes a transform VBO per DrawMeshInstanced call.
    // A single actor limb or isolated part only needs a model uniform.
    if (single_draw) {
        DrawMesh(meshes[mesh],*pass,world_matrix(matrices));
        return;
    }
    if (count>instance_capacity) {
        Matrix *larger=MemRealloc(instance_buffer,(unsigned int)(count*sizeof(Matrix)));
        if (!larger) { ep_diag_event("matrix_allocation_failed",mesh,count); return; }
        instance_buffer=larger;
        instance_capacity=count;
    }
    for (int i=0;i<count;i++) instance_buffer[i]=world_matrix(matrices+i*16);
    DrawMeshInstanced(meshes[mesh],*pass,instance_buffer,count);
}
void ep_sphere(const float *p,float r,uint32_t c){DrawSphere((Vector3){p[0],p[1],p[2]},r,rgba(c));}
void ep_text(float x,float y,float size,const char *text,uint32_t color){DrawTextEx(font,text,(Vector2){x,y},size,1,rgba(color));}
void ep_rect(float x,float y,float w,float h,uint32_t c){DrawRectangleRec((Rectangle){x,y,w,h},rgba(c));}
// SetWindowSize uses GLFW window coordinates. GetScreenWidth gives raylib
// logical units, which diverge on Windows and X11 when high-DPI is enabled.
typedef struct GLFWwindow GLFWwindow;
extern GLFWwindow *glfwGetCurrentContext(void);
extern void glfwGetWindowSize(GLFWwindow *window, int *width, int *height);
static Vector2 window_position;
static int window_width, window_height, window_maximized;
int ep_fullscreen(void) {
    if (IsWindowFullscreen()) {
        ToggleFullscreen();
        RestoreWindow();
        if (window_width > 0 && window_height > 0) {
            SetWindowSize(window_width, window_height);
            SetWindowPosition((int)window_position.x, (int)window_position.y);
        }
        if (window_maximized) MaximizeWindow();
    } else {
        GLFWwindow *window = glfwGetCurrentContext();
        if (!window) return 0;
        window_position = GetWindowPosition();
        glfwGetWindowSize(window, &window_width, &window_height);
        window_maximized = IsWindowMaximized();
        ToggleFullscreen();
    }
    return IsWindowFullscreen();
}
void ep_capture(const char *path){ep_diag_stage(EP_DIAG_CAPTURE);Image image=LoadImageFromScreen();ExportImage(image,path);UnloadImage(image);}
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
static struct {uint64_t serial;Matrix transform;} attachment_poses[256];
static int pose_count,collect_poses;
extern Model *ep_avatar_resident_model(uint64_t serial);
void ep_shadow_poses_begin(void){pose_count=0;collect_poses=1;}
void ep_shadow_poses_end(void){collect_poses=0;}
void ep_shadow_attachments(void){
    Material *pass=ep_light_depth_material(1);
    if(!pass)return;
    for(int i=0;i<pose_count;i++){
        Model *model=ep_avatar_resident_model(attachment_poses[i].serial);
        if(!model)continue;
        for(int j=0;j<model->meshCount;j++)
            DrawMesh(model->meshes[j],*pass,attachment_poses[i].transform);
    }
}
void ep_draw_lit_attachment(Model *model,uint64_t serial) {
    if(collect_poses && pose_count<256){
        attachment_poses[pose_count].serial=serial;attachment_poses[pose_count++].transform=model->transform;
    }
    const int style=4, single=1;
    SetShaderValue(lit,world_uniforms.singleDraw,&single,SHADER_UNIFORM_INT);
    SetShaderValue(lit,world_uniforms.style,&style,SHADER_UNIFORM_INT);
    for(int i=0;i<model->meshCount;i++){
        Material mat=model->materials[model->meshMaterial[i]];
        mat.shader=lit;
        MaterialMap saved=mat.maps[MATERIAL_MAP_EMISSION];
        ep_light_material(.6f,0);ep_light_bind(&mat);
        DrawMesh(model->meshes[i],mat,model->transform);
        mat.maps[MATERIAL_MAP_EMISSION]=saved;
    }
}
void ep_preview_light(const float *eye) {
    ep_light_preview();
    ep_shadow_poses_begin();ep_shadow_poses_end();
    Vector3 sun = Vector3Normalize((Vector3){-.5f,.69282f,.45f});
    int underwater=0;
    float daylight=1.0f;
    SetShaderValue(lit,world_uniforms.eye,eye,SHADER_UNIFORM_VEC3);
    SetShaderValue(lit,world_uniforms.sun,&sun,SHADER_UNIFORM_VEC3);
    SetShaderValue(lit,world_uniforms.daylight,&daylight,SHADER_UNIFORM_FLOAT);
    SetShaderValue(lit,world_uniforms.underwater,&underwater,SHADER_UNIFORM_INT);
}
// Port of classicSunDirection, nightSkyAmount and the terrain water fog.
void ep_environment(const float *p,const float *target,float hour,float dt,float depth,float level){
    sky_pending=true;
    float angle=(hour-6.0f)*PI/12.0f;
    Vector3 sun=Vector3Normalize((Vector3){cosf(angle),sinf(angle)*.8f,.45f});
    ep_light_set_sun(sun);
    float a=Clamp((sun.y+.05f)/.35f,0,1);
    float daylight=a*a*(3-2*a);
    float blend=Clamp((daylight-.04f)/(.72f-.04f),0,1);
    float target_night=1-blend*blend*(3-2*blend);
    if(night_amount<0)night_amount=target_night;
    else night_amount+=(target_night-night_amount)*(1-expf(-Clamp(dt,0,.1f)/2.5f));

    ep_water_environment(p,&sun.x,daylight,depth,level,dt);
    int underwater=ep_water_underwater();
    Vector3 fog=underwater==2?(Vector3){35/255.f,127/255.f,174/255.f}:(Vector3){55/255.f,139/255.f,171/255.f};
    Vector2 fog_range=underwater==2?(Vector2){-89.8f*.58f/.42f,89.8f}:(Vector2){2,65};
    Vector3 eye={p[0],p[1],p[2]},look={target[0],target[1],target[2]};
    Vector3 forward=Vector3Normalize(Vector3Subtract(look,eye));
    Vector3 right=Vector3Normalize(Vector3CrossProduct(forward,(Vector3){0,1,0}));
    Vector3 up=Vector3CrossProduct(right,forward);
    Vector2 screen={(float)GetRenderWidth(),(float)GetRenderHeight()};
    SetShaderValue(lit,world_uniforms.eye,p,SHADER_UNIFORM_VEC3);
    SetShaderValue(lit,world_uniforms.sun,&sun,SHADER_UNIFORM_VEC3);
    SetShaderValue(lit,world_uniforms.daylight,&daylight,SHADER_UNIFORM_FLOAT);
    SetShaderValue(lit,world_uniforms.underwater,&underwater,SHADER_UNIFORM_INT);
    SetShaderValue(lit,world_uniforms.waterFog,&fog,SHADER_UNIFORM_VEC3);
    SetShaderValue(lit,world_uniforms.waterFogRange,&fog_range,SHADER_UNIFORM_VEC2);

    SetShaderValue(sky_shader,sky_uniforms.forward,&forward,SHADER_UNIFORM_VEC3);
    SetShaderValue(sky_shader,sky_uniforms.right,&right,SHADER_UNIFORM_VEC3);
    SetShaderValue(sky_shader,sky_uniforms.up,&up,SHADER_UNIFORM_VEC3);
    SetShaderValue(sky_shader,sky_uniforms.screen,&screen,SHADER_UNIFORM_VEC2);
    SetShaderValue(sky_shader,sky_uniforms.sun,&sun,SHADER_UNIFORM_VEC3);
    SetShaderValue(sky_shader,sky_uniforms.nightAmount,&night_amount,SHADER_UNIFORM_FLOAT);
    SetShaderValue(sky_shader,sky_uniforms.underwater,&underwater,SHADER_UNIFORM_INT);
    SetShaderValue(sky_shader,sky_uniforms.waterFog,&fog,SHADER_UNIFORM_VEC3);
}
void ep_draw_sky(void){
    if(!sky_pending)return;
    sky_pending=false;
    BeginShaderMode(sky_shader);
    SetShaderValueTexture(sky_shader,sky_uniforms.nightSky,sky_night);
    SetShaderValueTexture(sky_shader,sky_uniforms.sunMask,sun_mask);
    SetShaderValueTexture(sky_shader,sky_uniforms.moonDisc,moon_disc);
    DrawTexturePro(sky_day,(Rectangle){0,0,(float)sky_day.width,(float)sky_day.height},
        (Rectangle){0,0,1,1},(Vector2){0,0},0,WHITE);
    EndShaderMode();
}
void ep_sky(const float *p,const float *target,int night){
    ep_environment(p,target,night?0.f:14.f,1.f/60.f,0,0);
    ep_draw_sky();
}


Mesh *ep_mesh_data(int id){return id>=0&&id<mesh_count?&meshes[id]:NULL;}
void ep_skin_draw(int mesh,const float *matrix,unsigned int tint,int part,int flags,Texture2D face,Texture2D top,Texture2D bottom,Texture2D tshirt){
 if(mesh<0||mesh>=mesh_count)return;MaterialMap saved[4];int maps[4]={MATERIAL_MAP_DIFFUSE,MATERIAL_MAP_SPECULAR,MATERIAL_MAP_NORMAL,MATERIAL_MAP_ROUGHNESS};Texture2D textures[4]={face,top,bottom,tshirt};
 for(int i=0;i<4;i++){saved[i]=material.maps[maps[i]];material.maps[maps[i]].texture=textures[i];}
 BoundingBox bounds=mesh_bounds[mesh];Vector3 extent=Vector3Subtract(bounds.max,bounds.min);
 SetShaderValue(lit,world_uniforms.bodyMin,&bounds.min,SHADER_UNIFORM_VEC3);SetShaderValue(lit,world_uniforms.bodySize,&extent,SHADER_UNIFORM_VEC3);SetShaderValue(lit,world_uniforms.bodyPart,&part,SHADER_UNIFORM_INT);SetShaderValue(lit,world_uniforms.apparel,&flags,SHADER_UNIFORM_INT);
 ep_light_material(.83f,0);
 int previous=render_style;render_style=3;ep_instances(mesh,matrix,1,tint);render_style=previous;for(int i=0;i<4;i++)material.maps[maps[i]]=saved[i];
}
