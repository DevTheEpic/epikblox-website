#include "place_lighting.h"
#include "ep_diagnostics.h"
#include "raymath.h"
// rlgl functions exported by the pinned raylib 6 build.
extern void rlDrawRenderBatchActive(void);
extern Matrix rlGetMatrixModelview(void),rlGetMatrixProjection(void);
extern void rlSetMatrixModelview(Matrix view),rlSetMatrixProjection(Matrix projection);
extern void rlEnableDepthTest(void),rlEnableDepthMask(void),rlEnableColorBlend(void),rlDisableColorBlend(void);
extern void rlViewport(int x,int y,int width,int height);
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Fixed upper bounds keep creator-authored lights from allocating GPU resources.
enum {MAX_LIGHTS=8,MAX_TILES=13};
typedef struct {
    unsigned int shader;
    int quality,count,tileCount,albedo,position,color,direction,tangent,shape;
    int voxelOrigin,voxelLayout,voxelTiles;
} LightBindings;
static LightBindings bindings[2];
static Material depth;
static RenderTexture2D atlas;
static int quality=1,side,atlasGrid,lightCount,tileCount,inPass,singleLoc,vpLoc;
static Matrix matrices[MAX_TILES],savedView,savedProjection;
static Vector4 planes[6];
static Vector3 sunlight={.4f,.8f,.2f};
static Vector4 positions[MAX_LIGHTS],colors[MAX_LIGHTS],directions[MAX_LIGHTS],tangents[MAX_LIGHTS],shapes[MAX_LIGHTS];
static Vector2 surface={.68f,0};
static Vector3 shadowCenter,cachedCenter,cachedSun;
static double nextVoxelUpdate;
static int cachedCount=-1,cachedQuality=-1;
static EpPlaceLight cachedLights[MAX_LIGHTS];
static char profile[4096];
static const char *depth_vs="#version 330\nin vec3 vertexPosition;in mat4 instanceTransform;uniform mat4 matModel,lightVP;uniform int singleDraw;void main(){gl_Position=lightVP*(singleDraw!=0?matModel:instanceTransform)*vec4(vertexPosition,1.);}";
static const char *depth_fs="#version 330\nout vec4 finalColor;void main(){float d=min(gl_FragCoord.z,.999999);vec3 e=fract(d*vec3(1.,255.,65025.));e.xy-=e.yz/255.;finalColor=vec4(e,1.);}";
static Vector3 vec(const float *p){return (Vector3){p[0],p[1],p[2]};}
void ep_light_override(int value){quality=(int)Clamp(value,0,2);nextVoxelUpdate=0.;}
int ep_light_quality(void){return quality;}
void ep_light_set_quality(int value){
    int next=(int)Clamp((float)value,0,2);
    if(next==quality)return;
    quality=next;
    if(profile[0]){char encoded[2]={(char)('0'+quality),0};SaveFileText(profile,encoded);}
}
void ep_light_profile(const char *folder){
    if(!folder || snprintf(profile,sizeof(profile),"%s/lighting-quality.txt",folder)>=(int)sizeof(profile)){profile[0]=0;return;}
    if(FileExists(profile)){char *value=LoadFileText(profile);if(value && value[0]>='0'&&value[0]<='2'&&value[1]==0)quality=value[0]-'0';UnloadFileText(value);}
}
void ep_light_set_sun(Vector3 direction){sunlight=direction.y>=0?direction:Vector3Negate(direction);}
static const char *voxelFragment =
#include "voxel_shadow_bake.glsl.inc"
;
static RenderTexture2D voxels;
static Shader voxelShader;
static Vector4 voxelLayout;
static Vector3 voxelOrigin;
static Vector2 voxelTiles;
static struct { int depth,grid,samples,layout,origin,sun,emitters,points,matrices[MAX_TILES]; } bake;

static void closeVoxels(void){
    if(voxels.id)UnloadRenderTexture(voxels);
    if(voxelShader.id)UnloadShader(voxelShader);
    voxels=(RenderTexture2D){0};voxelShader=(Shader){0};
}
static bool prepareVoxels(void){
    if(!voxelShader.id){
        voxelShader=LoadShaderFromMemory(NULL,voxelFragment);
        bake.depth=GetShaderLocation(voxelShader,"depthAtlas");
        if(!IsShaderValid(voxelShader)||bake.depth<0){closeVoxels();return false;}
        bake.grid=GetShaderLocation(voxelShader,"tileGrid");bake.samples=GetShaderLocation(voxelShader,"samplesPerCell");
        bake.layout=GetShaderLocation(voxelShader,"voxelLayout");bake.origin=GetShaderLocation(voxelShader,"voxelOrigin");
        bake.sun=GetShaderLocation(voxelShader,"sunDirection");bake.emitters=GetShaderLocation(voxelShader,"emitters[0]");
        bake.points=GetShaderLocation(voxelShader,"pointEmitters");
        for(int i=0;i<MAX_TILES;i++){
            char name[32];snprintf(name,sizeof(name),"shadowVP[%d]",i);
            bake.matrices[i]=GetShaderLocation(voxelShader,name);
        }
    }
    const int n=quality==2?64:48, height=quality==2?40:32, columns=8;
    const float cell=quality==2?2.0f:3.0f;
    voxelLayout=(Vector4){(float)n,(float)height,(float)columns,cell};
    if(voxels.texture.width!=n*columns||voxels.texture.height!=height*n/columns){
        if(voxels.id)UnloadRenderTexture(voxels);
        voxels=LoadRenderTexture(n*columns,height*n/columns);
        if(!IsRenderTextureValid(voxels)){closeVoxels();return false;}
        SetTextureFilter(voxels.texture,TEXTURE_FILTER_BILINEAR);
        SetTextureWrap(voxels.texture,TEXTURE_WRAP_CLAMP);
    }
    voxelOrigin=(Vector3){(floorf(shadowCenter.x/cell)-n/2)*cell,
        (floorf(shadowCenter.y/cell)-height/2)*cell,(floorf(shadowCenter.z/cell)-n/2)*cell};
    return true;
}
void ep_light_voxel_info(float *layout){
    layout[0]=tileCount?voxelLayout.x:0;layout[1]=tileCount?voxelLayout.y:0;
    layout[2]=tileCount?voxelLayout.x:0;layout[3]=tileCount?voxelLayout.w:0;
}
static void bakeVoxels(void){
    Vector4 emitters[2]={{0,0,0,-1},{0,0,0,-1}};
    float points[2]={0,0};int used=0;
    for(int i=0;i<lightCount&&used<2;i++){
        if(shapes[i].z<0)continue;
        emitters[used]=(Vector4){positions[i].x,positions[i].y,positions[i].z,shapes[i].z};
        points[used]=directions[i].w==0.0f?1.0f:0.0f;used++;
    }
    voxelTiles=(Vector2){emitters[0].w,emitters[1].w};
    int samples=quality==2?4:2;
    BeginTextureMode(voxels);
    rlDisableDepthTest();rlDisableColorBlend();
    BeginShaderMode(voxelShader);
    SetShaderValueTexture(voxelShader,bake.depth,atlas.texture);
    SetShaderValue(voxelShader,bake.grid,&atlasGrid,SHADER_UNIFORM_INT);
    SetShaderValue(voxelShader,bake.samples,&samples,SHADER_UNIFORM_INT);
    SetShaderValue(voxelShader,bake.layout,&voxelLayout,SHADER_UNIFORM_VEC4);
    SetShaderValue(voxelShader,bake.origin,&voxelOrigin,SHADER_UNIFORM_VEC3);
    SetShaderValue(voxelShader,bake.sun,&sunlight,SHADER_UNIFORM_VEC3);
    SetShaderValueV(voxelShader,bake.emitters,emitters,SHADER_UNIFORM_VEC4,2);
    SetShaderValue(voxelShader,bake.points,points,SHADER_UNIFORM_VEC2);
    for(int i=0;i<tileCount;i++)SetShaderValueMatrix(voxelShader,bake.matrices[i],matrices[i]);
    DrawRectangle(0,0,voxels.texture.width,voxels.texture.height,WHITE);
    EndShaderMode();EndTextureMode();
}
static void resetAtlas(void){if(atlas.id)UnloadRenderTexture(atlas);atlas=(RenderTexture2D){0};side=atlasGrid=0;}
void ep_light_close(void){cachedCount=-1;nextVoxelUpdate=0.;closeVoxels();resetAtlas();if(depth.maps){UnloadShader(depth.shader);MemFree(depth.maps);}depth=(Material){0};memset(bindings,0,sizeof(bindings));}
static bool ensureAtlas(int needed){
    if(!quality){resetAtlas();return false;}
    int targetSide=quality==2?768:512;
    int grid=1;
    while(grid*grid<needed)grid++;
    if(!depth.maps){
        Shader shader=LoadShaderFromMemory(depth_vs,depth_fs);
        if(!IsShaderValid(shader)||GetShaderLocation(shader,"lightVP")<0)return false;
        depth=LoadMaterialDefault();depth.shader=shader;singleLoc=GetShaderLocation(shader,"singleDraw");vpLoc=GetShaderLocation(shader,"lightVP");
    }
    if(side!=targetSide || atlasGrid<grid){resetAtlas();atlas=LoadRenderTexture(targetSide*grid,targetSide*grid);
        if(!IsRenderTextureValid(atlas)){resetAtlas();return false;}
        side=targetSide;atlasGrid=grid;SetTextureFilter(atlas.texture,TEXTURE_FILTER_POINT);SetTextureWrap(atlas.texture,TEXTURE_WRAP_CLAMP);
    }
    return true;
}
static Matrix cameraVP(Vector3 eye,Vector3 dir,Vector3 up,Matrix projection){
    return MatrixMultiply(MatrixLookAt(eye,Vector3Add(eye,dir),up),projection);
}
static Vector3 safeUp(Vector3 dir){return fabsf(dir.y)>.98f?(Vector3){0,0,1}:(Vector3){0,1,0};}
int ep_light_begin(const EpPlaceLight *lights,int count,const float *eye,const float *forward){
    const int active=(int)Clamp((float)count,0,quality==2?8:quality==1?4:2);
    const float cell=quality==2?2.f:3.f;
    shadowCenter=Vector3Add(vec(eye),Vector3Scale(vec(forward),quality==2?24.f:18.f));
    const double now=GetTime();
    if(quality && tileCount && now<nextVoxelUpdate && quality==cachedQuality && active==cachedCount
        && Vector3DistanceSqr(shadowCenter,cachedCenter)<cell*cell
        && Vector3DotProduct(sunlight,cachedSun)>.9999f
        && !memcmp(lights,cachedLights,(size_t)active*sizeof(*lights))){
        return 0;
    }
    cachedQuality=quality;cachedCount=active;cachedCenter=shadowCenter;cachedSun=sunlight;
    if(active)memcpy(cachedLights,lights,(size_t)active*sizeof(*lights));
    // The grid stays fixed in world space between updates. Moving casters refresh
    // at least 15 times per second on Balanced and 24 on High if frames allow.
    nextVoxelUpdate=now+(quality==2?1./24.:1./15.);
    tileCount=0;lightCount=active;
    int budget=quality==2?2:1;
    int needed=1;
    for(int i=0, left=budget;i<lightCount && left>0;i++){
        if(lights[i].shadows){needed+=lights[i].kind==0?6:1;left--;}
    }
    bool shadows=ensureAtlas(needed) && prepareVoxels();
    if(quality&&!shadows){quality=0;lightCount=lightCount>2?2:lightCount;ep_diag_event("shadow_atlas_unavailable",needed,0);}
    if(shadows){
        const float span=quality==2?208.f:136.f,step=span/side;
        Vector3 center=Vector3Add(voxelOrigin,(Vector3){voxelLayout.x*cell*.5f,voxelLayout.y*cell*.5f,voxelLayout.x*cell*.5f});
        Vector3 right=Vector3Normalize(Vector3CrossProduct(sunlight,safeUp(sunlight)));
        Vector3 up=Vector3Normalize(Vector3CrossProduct(right,sunlight));
        float x=Vector3DotProduct(center,right),y=Vector3DotProduct(center,up);
        center=Vector3Add(center,Vector3Add(Vector3Scale(right,roundf(x/step)*step-x),Vector3Scale(up,roundf(y/step)*step-y)));
        matrices[tileCount++]=cameraVP(Vector3Add(center,Vector3Scale(sunlight,250)),Vector3Negate(sunlight),up,MatrixOrtho(-span*.5,span*.5,-span*.5,span*.5,1,530));
    }
    static const Vector3 axis[6]={{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
    for(int i=0;i<lightCount;i++){
        const EpPlaceLight *p=&lights[i];Vector3 pos=vec(p->position),dir=Vector3Normalize(vec(p->direction));
        positions[i]=(Vector4){pos.x,pos.y,pos.z,p->range};directions[i]=(Vector4){dir.x,dir.y,dir.z,p->kind};
        colors[i]=(Vector4){p->color[0],p->color[1],p->color[2],p->intensity};
        tangents[i]=(Vector4){p->tangent[0],p->tangent[1],p->tangent[2],p->angle};
        shapes[i]=(Vector4){p->width,p->height,-1,0};
        if(!shadows || !budget || !p->shadows)continue;
        int faces=p->kind==0?6:1;shapes[i].z=(float)tileCount;budget--;
        double fov=p->kind==0?90.:(p->kind==2?165.:Clamp(p->angle,5,165));
        Matrix projection=MatrixPerspective(fov*DEG2RAD,1,.075,p->range);
        for(int j=0;j<faces;j++){
            Vector3 d=faces==6?axis[j]:dir;matrices[tileCount++]=cameraVP(pos,d,safeUp(d),projection);
        }
    }
    if(tileCount){
        rlDrawRenderBatchActive();savedView=rlGetMatrixModelview();savedProjection=rlGetMatrixProjection();
        BeginTextureMode(atlas);ClearBackground(WHITE);rlEnableDepthTest();rlEnableDepthMask();rlDisableColorBlend();inPass=1;
    }
    return tileCount;
}
void ep_light_tile(int index,float *clipPlanes){
    rlViewport((index%atlasGrid)*side,(index/atlasGrid)*side,side,side);
    Matrix m=matrices[index];
    Vector4 row[4]={{m.m0,m.m4,m.m8,m.m12},{m.m1,m.m5,m.m9,m.m13},{m.m2,m.m6,m.m10,m.m14},{m.m3,m.m7,m.m11,m.m15}};
    for(int i=0;i<3;i++){planes[i*2]=Vector4Add(row[3],row[i]);planes[i*2+1]=Vector4Subtract(row[3],row[i]);}
    memcpy(clipPlanes,planes,sizeof(planes));
    SetShaderValueMatrix(depth.shader,vpLoc,m);
}
bool ep_shadow_bounds(BoundingBox box){
    for(int i=0;i<6;i++){
        Vector4 p=planes[i];float d=p.w+p.x*(p.x>=0?box.max.x:box.min.x)+p.y*(p.y>=0?box.max.y:box.min.y)+p.z*(p.z>=0?box.max.z:box.min.z);
        if(d<0)return false;
    }
    return true;
}
Material *ep_light_depth_material(int single){
    if(!inPass)return NULL;
    SetShaderValue(depth.shader,singleLoc,&single,SHADER_UNIFORM_INT);return &depth;
}
static LightBindings *locations(Shader shader){
    LightBindings *b=&bindings[0];
    if(b->shader&&b->shader!=shader.id)b=&bindings[1];
    if(b->shader==shader.id)return b;
    b->shader=shader.id;
    b->quality=GetShaderLocation(shader,"lightQuality");b->count=GetShaderLocation(shader,"lightCount");b->tileCount=GetShaderLocation(shader,"shadowCount");
    b->voxelLayout=GetShaderLocation(shader,"voxelLayout");
    b->voxelOrigin=GetShaderLocation(shader,"voxelOrigin");
    b->voxelTiles=GetShaderLocation(shader,"voxelTiles");
    b->albedo=GetShaderLocation(shader,"materialFactors");
    b->position=GetShaderLocation(shader,"lightPos[0]");b->color=GetShaderLocation(shader,"lightColor[0]");
    b->direction=GetShaderLocation(shader,"lightDirKind[0]");b->tangent=GetShaderLocation(shader,"lightTan[0]");b->shape=GetShaderLocation(shader,"lightShape[0]");
    shader.locs[SHADER_LOC_MAP_EMISSION]=GetShaderLocation(shader,"shadowVoxels");return b;
}
static unsigned updateGeneration=1,boundGeneration[2];
void ep_light_finish(void){
    if(inPass){EndTextureMode();bakeVoxels();rlSetMatrixModelview(savedView);rlSetMatrixProjection(savedProjection);rlEnableDepthTest();rlEnableDepthMask();rlEnableColorBlend();inPass=0;}
    updateGeneration++;
}
void ep_light_preview(void){tileCount=lightCount=0;updateGeneration++;surface=(Vector2){.68f,0};}
void ep_light_material(float roughness,float metalness){surface=(Vector2){roughness,metalness};}
void ep_light_bind(Material *m){
    Shader shader=m->shader;LightBindings *b=locations(shader);
    if(b->albedo>=0)SetShaderValue(shader,b->albedo,&surface,SHADER_UNIFORM_VEC2);
    m->maps[MATERIAL_MAP_EMISSION].texture=voxels.texture;
    int index=(int)(b-bindings);if(boundGeneration[index]==updateGeneration)return;boundGeneration[index]=updateGeneration;
    SetShaderValue(shader,b->quality,&quality,SHADER_UNIFORM_INT);SetShaderValue(shader,b->count,&lightCount,SHADER_UNIFORM_INT);SetShaderValue(shader,b->tileCount,&tileCount,SHADER_UNIFORM_INT);
    if(tileCount){
        SetShaderValue(shader,b->voxelLayout,&voxelLayout,SHADER_UNIFORM_VEC4);
        SetShaderValue(shader,b->voxelOrigin,&voxelOrigin,SHADER_UNIFORM_VEC3);
        SetShaderValue(shader,b->voxelTiles,&voxelTiles,SHADER_UNIFORM_VEC2);
    }
    if(lightCount){
      SetShaderValueV(shader,b->position,positions,SHADER_UNIFORM_VEC4,lightCount);SetShaderValueV(shader,b->color,colors,SHADER_UNIFORM_VEC4,lightCount);
      SetShaderValueV(shader,b->direction,directions,SHADER_UNIFORM_VEC4,lightCount);SetShaderValueV(shader,b->tangent,tangents,SHADER_UNIFORM_VEC4,lightCount);
      SetShaderValueV(shader,b->shape,shapes,SHADER_UNIFORM_VEC4,lightCount);
    }
}
