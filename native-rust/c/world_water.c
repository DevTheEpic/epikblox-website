#include "world_water.h"
#include "place_lighting.h"
#include "terrain_view.h"
#include "raylib.h"
#include "raymath.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// raylib's public rlgl state controls. The graphics device is owned by raylib.
extern void rlDrawRenderBatchActive(void);
extern void rlEnableDepthMask(void);
extern void rlDisableDepthMask(void);
extern void rlEnableBackfaceCulling(void);
extern void rlDisableBackfaceCulling(void);

// classic-water.js, terrain-water.js and terrain106.js use the same 25 archived
// normal frames. Depth travels with each vertex so the waves fade at the shore.
static const char *water_vertex =
    "#version 330\n"
    "in vec3 vertexPosition; in vec2 vertexTexCoord; uniform mat4 mvp;\n"
    "uniform float time; uniform int revival; out vec3 surface; out float depth;\n"
    "void main(){\n"
    "  surface=vertexPosition; depth=vertexTexCoord.x;\n"
    "  float x=surface.x,z=surface.z,f=6.2831853/(85.*sqrt(.6)),phase=time*12.*f;\n"
    "  float wave=revival!=0 ? (sin((z-x)*f-phase)+sin((z+x)*f+phase))*.6\n"
    "    : (sin(x*.09+time*1.5)+sin(z*.13+x*.025-time*1.1))*.16;\n"
    "  surface.y+=wave*smoothstep(0.,3.,depth); gl_Position=mvp*vec4(surface,1.);\n"
    "}\n";
static const char *water_fragment =
    "#version 330\n"
    "uniform sampler2D texture0; uniform float time,daylight; uniform int revival,underwater;\n"
    "uniform vec3 eye,sun; in vec3 surface; in float depth; out vec4 finalColor;\n"
#include "place_lighting.glsl.inc"
    "vec2 normalFrame(vec2 uv,float frame){\n"
    "  vec2 tile=vec2(mod(frame,5.),floor(frame/5.));\n"
    "  return texture(texture0,(tile*130.+1.5+fract(uv)*128.)/650.).xy*2.-1.;\n"
    "}\n"
    "void main(){\n"
    "  float frame=mod(time*12.,25.),first=floor(frame); vec2 uv=surface.xz*.05;\n"
    "  vec2 ripple=mix(normalFrame(uv,first),normalFrame(uv,mod(first+1.,25.)),fract(frame));\n"
    "  float f=6.2831853/(85.*sqrt(.6)),phase=time*12.*f; vec2 gradient;\n"
    "  if(revival!=0){float a=cos((surface.z-surface.x)*f-phase),b=cos((surface.z+surface.x)*f+phase);\n"
    "    gradient=vec2(b-a,a+b)*f*.6+ripple*.25;}\n"
    "  else{float a=cos(surface.x*.09+time*1.5),b=cos(surface.z*.13+surface.x*.025-time*1.1);\n"
    "    gradient=vec2(a*.0144+b*.004,b*.0208)+ripple*.3;}\n"
    "  gradient*=smoothstep(0.,3.,depth); vec3 n=normalize(vec3(-gradient.x,1.,-gradient.y));\n"
    "  if(!gl_FrontFacing)n=-n; vec3 view=normalize(eye-surface);\n"
    "  float fresnel=.0204+.9796*pow(1.-clamp(dot(n,view),0.,1.),5.);\n"
    "  vec3 color=revival!=0?vec3(35,127,174)/255.:vec3(22,123,172)/255.;\n"
    "  vec3 L=sun.y>=0.?sun:-sun;vec3 base=illuminate(mix(color*.58,color,exp(-depth*.07)),surface,n,view,L,daylight,visibility(0,surface,n,L),vec2(.18,0.));\n"
    "  float alpha=mix(mix(.62,.92,1.-exp(-depth*.16)),1.,fresnel);\n"
    "  float d=distance(eye,surface); if(underwater!=0){vec3 fog=revival!=0?vec3(35,127,174)/255.:vec3(55,139,171)/255.;vec2 range=revival!=0?vec2(-89.8*.58/.42,89.8):vec2(2.,65.);base=mix(base,fog,smoothstep(range.x,range.y,d));alpha=1.;}else{base=mix(base,mix(vec3(.04,.06,.15),vec3(.66,.8,.91),daylight),smoothstep(450.,1400.,d));}\n"
    "  finalColor=vec4(base,alpha);\n"
    "}\n";

enum { CHUNK_CELLS = 32, CHUNK_VERTICES = CHUNK_CELLS * CHUNK_CELLS * 12 };
typedef struct { Vector3 p; float depth; } WaterVertex;
typedef struct { Mesh mesh; BoundingBox bounds; } WaterChunk;
static WaterChunk *chunks;
static int chunk_count, revival_water, underwater;
static Material water_material;
static float water_time;
static int time_loc, sky_loc, sun_loc, eye_loc, revival_loc, under_loc;

static float fade(float value) {
    float t=Clamp(value,0.0f,1.0f);
    return t*t*(3.0f-2.0f*t);
}

int ep_water_init(const char *assets) {
    char path[4096];
    snprintf(path,sizeof(path),"%s/water-normal-atlas.png",assets);
    Shader shader=LoadShaderFromMemory(water_vertex,water_fragment);
    time_loc=GetShaderLocation(shader,"time");
    if(!IsShaderValid(shader)||time_loc<0)return 0;
    Texture2D normals=LoadTexture(path);
    if(normals.width!=650||normals.height!=650){
        if(normals.id)UnloadTexture(normals);
        UnloadShader(shader);
        return 0;
    }
    SetTextureFilter(normals,TEXTURE_FILTER_BILINEAR);
    water_material=LoadMaterialDefault();
    water_material.shader=shader;
    water_material.maps[MATERIAL_MAP_DIFFUSE].texture=normals;
    sky_loc=GetShaderLocation(shader,"daylight");
    sun_loc=GetShaderLocation(shader,"sun");
    eye_loc=GetShaderLocation(shader,"eye");
    revival_loc=GetShaderLocation(shader,"revival");
    under_loc=GetShaderLocation(shader,"underwater");
    return 1;
}

void ep_water_reset(void) {
    for(int i=0;i<chunk_count;i++)UnloadMesh(chunks[i].mesh);
    free(chunks);
    chunks=NULL;
    chunk_count=0;
    water_time=0;
    underwater=0;
}

void ep_water_close(void) {
    ep_water_reset();
    if(water_material.maps){water_material.maps[MATERIAL_MAP_EMISSION].texture=(Texture2D){0};UnloadMaterial(water_material);}
    water_material=(Material){0};
}

// Clip against the actual terrain/level intersection as in iterateWaterTriangles.
static int emit_wet_triangle(WaterVertex *out, Vector3 a, Vector3 b, Vector3 c, float level) {
    Vector3 corners[3]={a,b,c};
    WaterVertex polygon[4];
    int count=0,written=0;
    for(int i=0;i<3;i++){
        Vector3 v=corners[i], next=corners[(i+1)%3];
        int wet=v.y<level;
        if(wet)polygon[count++]=(WaterVertex){{v.x,level+.025f,v.z},level-v.y};
        if(wet!=(next.y<level)){
            float fraction=(level-v.y)/(next.y-v.y);
            Vector3 edge=Vector3Lerp(v,next,fraction);
            polygon[count++]=(WaterVertex){{edge.x,level+.025f,edge.z},0};
        }
    }
    for(int i=1;i+1<count;i++){
        out[written++]=polygon[0];
        out[written++]=polygon[i];
        out[written++]=polygon[i+1];
    }
    return written;
}

static Vector3 corner(int x,int z,int stride,float cell,const float *origin,const float *heights) {
    return (Vector3){origin[0]+x*cell,heights[z*stride+x],origin[1]+z*cell};
}

static int upload_chunk(WaterVertex *buffer,int count) {
    Mesh mesh={0};
    mesh.vertexCount=count;
    mesh.triangleCount=count/3;
    mesh.vertices=MemAlloc((unsigned int)(count*3*sizeof(float)));
    mesh.texcoords=MemAlloc((unsigned int)(count*2*sizeof(float)));
    if(!mesh.vertices||!mesh.texcoords){
        MemFree(mesh.vertices);
        MemFree(mesh.texcoords);
        return 0;
    }
    for(int v=0;v<count;v++){
        memcpy(mesh.vertices+v*3,&buffer[v].p,3*sizeof(float));
        mesh.texcoords[v*2]=buffer[v].depth;
        mesh.texcoords[v*2+1]=0;
    }
    UploadMesh(&mesh,false);
    if(!mesh.vboId||!mesh.vboId[0]){UnloadMesh(mesh);return 0;}
    BoundingBox bounds = GetMeshBoundingBox(mesh);
    // The revival vertex shader displaces the surface by at most 1.2 studs.
    bounds.min.y -= 1.2f;
    bounds.max.y += 1.2f;
    chunks[chunk_count++] = (WaterChunk){mesh, bounds};
    return 1;
}

int ep_water_build(int columns,int rows,float cell,const float *origin,const float *heights,float level,int revival,int heightfield) {
    ep_water_reset();
    if(columns<1||rows<1||columns>1024||rows>1024||!heights||!origin)return 0;
    revival_water=revival;
    chunks=calloc((size_t)((columns+31)/32)*((rows+31)/32),sizeof(*chunks));
    WaterVertex *buffer=malloc(CHUNK_VERTICES*sizeof(*buffer));
    if(!buffer||!chunks){free(buffer);ep_water_reset();return 0;}
    int stride=columns+1;
    for(int cz=0;cz<rows;cz+=CHUNK_CELLS)for(int cx=0;cx<columns;cx+=CHUNK_CELLS){
        int count=0,xmax=cx+CHUNK_CELLS<columns?cx+CHUNK_CELLS:columns;
        for(int z=cz;z<rows&&z<cz+CHUNK_CELLS;z++)for(int x=cx;x<xmax;x++){
            int end=x+1;
            Vector3 a=corner(x,z,stride,cell,origin,heights);
            Vector3 c=corner(x,z+1,stride,cell,origin,heights);
            if(heightfield&&a.y<level&&c.y<level&&heights[z*stride+end]<level&&heights[(z+1)*stride+end]<level){
                while(end<xmax&&end%4!=0&&heights[z*stride+end+1]<level&&heights[(z+1)*stride+end+1]<level)end++;
            }
            Vector3 b=corner(end,z,stride,cell,origin,heights);
            Vector3 d=corner(end,z+1,stride,cell,origin,heights);
            count+=emit_wet_triangle(buffer+count,a,c,b,level);
            count+=emit_wet_triangle(buffer+count,b,c,d,level);
            x=end-1;
        }
        if(count&&!upload_chunk(buffer,count)){free(buffer);ep_water_reset();return 0;}
    }
    free(buffer);
    return 1;
}

void ep_water_environment(const float *eye,const float *sun,float daylight,float depth,float level,float dt) {
    water_time+=Clamp(dt,0.0f,.1f);
    float frequency=2.0f*PI/(85.0f*sqrtf(.6f)),phase=water_time*12.0f*frequency;
    float surface=level+.025f;
    if(revival_water)surface+=.6f*fade(depth/3.0f)*(sinf((eye[2]-eye[0])*frequency-phase)+sinf((eye[2]+eye[0])*frequency+phase));
    underwater=chunk_count&&depth>0&&(revival_water?eye[1]<(surface+(underwater?.08f:-.08f)):eye[1]<level);
    if(!chunk_count)return;
    Shader shader=water_material.shader;
    SetShaderValue(shader,time_loc,&water_time,SHADER_UNIFORM_FLOAT);
    SetShaderValue(shader,sky_loc,&daylight,SHADER_UNIFORM_FLOAT);
    SetShaderValue(shader,sun_loc,sun,SHADER_UNIFORM_VEC3);
    SetShaderValue(shader,eye_loc,eye,SHADER_UNIFORM_VEC3);
    SetShaderValue(shader,revival_loc,&revival_water,SHADER_UNIFORM_INT);
    SetShaderValue(shader,under_loc,&underwater,SHADER_UNIFORM_INT);
}
int ep_water_underwater(void){return underwater?(revival_water?2:1):0;}
void ep_transparency(int enabled) {
    rlDrawRenderBatchActive();
    if(enabled)rlDisableDepthMask();
    else rlEnableDepthMask();
}
void ep_water_draw(void) {
    if(!chunk_count)return;
    ep_light_bind(&water_material);
    rlDrawRenderBatchActive();
    rlDisableDepthMask();
    rlDisableBackfaceCulling();
    for (int i = 0; i < chunk_count; ++i) {
        if (ep_terrain_visible(chunks[i].bounds)) DrawMesh(chunks[i].mesh, water_material, MatrixIdentity());
    }
    rlEnableBackfaceCulling();
    rlEnableDepthMask();
}
