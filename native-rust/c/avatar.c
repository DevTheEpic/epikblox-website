#include "raylib.h"
#include "raymath.h"
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
extern Mesh *ep_mesh_data(int id);
extern void ep_skin_draw(int mesh,const float *matrix,unsigned int tint,int part,int flags,Texture2D face,Texture2D top,Texture2D bottom,Texture2D tshirt);
extern void ep_ui_suspend(void);
extern void ep_ui_resume(void);
extern float ep_ui_pixel_scale(void);
static struct {char path[4096];Texture2D texture;unsigned long used;int clean;} textures[64];
static struct {char path[4096];Model model;BoundingBox bounds;unsigned long used;} models[48];
static unsigned long tick;
static char asset_root[4096];
static Image guides[2];
static RenderTexture2D preview;

static Texture2D texture(const char *path,int clean){
    if(!path||!path[0])return (Texture2D){0};
    int index=-1;for(int i=0;i<64;i++)if(textures[i].clean==clean&&!strcmp(textures[i].path,path)){index=i;break;}
    if(index<0){if(!FileExists(path))return (Texture2D){0};unsigned long oldest=~0ul;for(int i=0;i<64;i++)if(textures[i].used<oldest){oldest=textures[i].used;index=i;}
        if(textures[index].texture.id)UnloadTexture(textures[index].texture);memset(&textures[index],0,sizeof(textures[index]));snprintf(textures[index].path,4096,"%s",path);textures[index].clean=clean;
        Image image=LoadImage(path);if(image.data&&strstr(path,"avatar-logo.png")&&image.width>1024){ImageResize(&image,1024,(int)(image.height*(1024.0/image.width)));}if(image.data&&image.width<=2048&&image.height<=2048){
            if(clean&&image.width==585&&image.height==559){ImageFormat(&image,PIXELFORMAT_UNCOMPRESSED_R8G8B8A8);unsigned char *pixels=image.data;for(int k=0;k<2;k++)if(guides[k].data){unsigned char *guide=guides[k].data;int matches=0;for(int p=0;p<585*559;p++){int n=p*4;if(guide[n+3]&&pixels[n+3]&&abs(pixels[n]-guide[n])<=3&&abs(pixels[n+1]-guide[n+1])<=3&&abs(pixels[n+2]-guide[n+2])<=3)matches++;}if(matches>=32)for(int p=0;p<585*559;p++){int n=p*4;if(guide[n+3]&&pixels[n+3]&&abs(pixels[n]-guide[n])<=3&&abs(pixels[n+1]-guide[n+1])<=3&&abs(pixels[n+2]-guide[n+2])<=3)pixels[n+3]=0;}}}
            textures[index].texture=LoadTextureFromImage(image);GenTextureMipmaps(&textures[index].texture);SetTextureFilter(textures[index].texture,TEXTURE_FILTER_TRILINEAR);SetTextureFilter(textures[index].texture,TEXTURE_FILTER_ANISOTROPIC_4X);SetTextureWrap(textures[index].texture,TEXTURE_WRAP_CLAMP);
        }if(image.data)UnloadImage(image);
    }textures[index].used=++tick;return textures[index].texture;
}
static Model *model(const char *path){
    if(!path||!path[0])return NULL;
    int index=-1;for(int i=0;i<48;i++)if(!strcmp(models[i].path,path)){index=i;break;}
    if(index<0){if(!FileExists(path))return NULL;unsigned long oldest=~0ul;for(int i=0;i<48;i++)if(models[i].used<oldest){oldest=models[i].used;index=i;}
        if(models[index].model.meshCount)UnloadModel(models[index].model);memset(&models[index],0,sizeof(models[index]));snprintf(models[index].path,4096,"%s",path);models[index].model=LoadModel(path);if(models[index].model.meshCount)models[index].bounds=GetModelBoundingBox(models[index].model);
    }models[index].used=++tick;return models[index].model.meshCount?&models[index].model:NULL;
}
void ep_avatar_init(const char *assets){snprintf(asset_root,sizeof(asset_root),"%s",assets);char path[4096];const char *files[]={"shirt-template.png","classic-shirt-template.png"};for(int i=0;i<2;i++){snprintf(path,sizeof(path),"%s/%s",assets,files[i]);if(FileExists(path)){guides[i]=LoadImage(path);if(guides[i].data&&(guides[i].width!=585||guides[i].height!=559)){UnloadImage(guides[i]);guides[i]=(Image){0};}if(guides[i].data)ImageFormat(&guides[i],PIXELFORMAT_UNCOMPRESSED_R8G8B8A8);}}}
void ep_avatar_close(void){for(int i=0;i<64;i++)if(textures[i].texture.id)UnloadTexture(textures[i].texture);for(int i=0;i<48;i++)if(models[i].model.meshCount)UnloadModel(models[i].model);for(int i=0;i<2;i++)if(guides[i].data)UnloadImage(guides[i]);if(preview.id)UnloadRenderTexture(preview);}
void ep_avatar(int mesh,const float *matrix,unsigned int tint,int part,const char *face,const char *top,const char *bottom,const char *tshirt){
    char path[4096];snprintf(path,sizeof(path),"%s/%s",asset_root,part==0?"face.png":"avatar-logo.png");Texture2D ink=texture(face&&face[0]&&part==0?face:path,0),shirt=texture(top,1),pants=texture(bottom,1),tee=texture(tshirt,0);
    ep_skin_draw(mesh,matrix,tint,part,(shirt.id?1:0)|(pants.id?2:0)|(tee.id?4:0),ink,shirt,pants,tee);
}
int ep_avatar_bounds(int mesh,float *low,float *high){Mesh *m=ep_mesh_data(mesh);if(!m)return 0;BoundingBox b=GetMeshBoundingBox(*m);memcpy(low,&b.min,12);memcpy(high,&b.max,12);return 1;}
int ep_model_bounds(const char *path,float *low,float *high){Model *m=model(path);if(!m)return 0;for(int i=0;i<48;i++)if(m==&models[i].model){memcpy(low,&models[i].bounds.min,12);memcpy(high,&models[i].bounds.max,12);return 1;}return 0;}
void ep_attachment(const char *path,const float *p){Model *m=model(path);if(!m)return;Matrix before=m->transform;Matrix transform={p[0],p[4],p[8],p[12],p[1],p[5],p[9],p[13],p[2],p[6],p[10],p[14],p[3],p[7],p[11],p[15]};m->transform=MatrixMultiply(before,transform);DrawModel(*m,(Vector3){0,0,0},1,WHITE);m->transform=before;}
void ep_preview_begin(float w,float h,const float *eye,const float *target,unsigned int color){
    extern void ep_preview_light(const float *eye);ep_preview_light(eye);float scale=ep_ui_pixel_scale();ep_ui_suspend();int width=(int)ceilf(w*scale),height=(int)ceilf(h*scale);if(!preview.id||preview.texture.width!=width||preview.texture.height!=height){if(preview.id)UnloadRenderTexture(preview);preview=LoadRenderTexture(width,height);}
    BeginTextureMode(preview);ClearBackground((Color){color>>24,(color>>16)&255,(color>>8)&255,color&255});Camera3D camera={.position={eye[0],eye[1],eye[2]},.target={target[0],target[1],target[2]},.up={0,1,0},.fovy=45,.projection=CAMERA_PERSPECTIVE};BeginMode3D(camera);
}
void ep_preview_end(float x,float y,float w,float h){EndMode3D();EndTextureMode();ep_ui_resume();DrawTexturePro(preview.texture,(Rectangle){0,0,(float)preview.texture.width,-(float)preview.texture.height},(Rectangle){x,y,w,h},(Vector2){0,0},0,WHITE);}

// Column-major transforms like the browser's THREE.Matrix4. raymath's
// MatrixMultiply takes the child first when composing parent * child.
static Matrix read_matrix(const float *p) {
    return (Matrix){p[0],p[4],p[8],p[12],p[1],p[5],p[9],p[13],
                    p[2],p[6],p[10],p[14],p[3],p[7],p[11],p[15]};
}
static Matrix compose(Matrix parent, Matrix child) { return MatrixMultiply(child,parent); }
static Vector3 vec3(const float *v) { return (Vector3){v[0],v[1],v[2]}; }
static Matrix placement(Vector3 p,Matrix rotation,Vector3 scale) {
    return compose(MatrixTranslate(p.x,p.y,p.z),compose(rotation,MatrixScale(scale.x,scale.y,scale.z)));
}
static void draw_attachment(const char *file,Matrix transform) {
    float16 data=MatrixToFloatV(transform);
    ep_attachment(file,data.v);
}

// Replicates accessories.js and accessory-anchors.js. Uploaded offsets are
// expressed in studs, while mesh bounds are in unscaled model coordinates.
void ep_fitted_accessory(const char *file,int type,int part,const float *bone,
                         const float *bounds,float units,const float *fit) {
    Vector3 min=vec3(bounds),max=vec3(bounds+3);
    Vector3 center=Vector3Scale(Vector3Add(max,min),.5f);
    Vector3 size=Vector3Subtract(max,min),scale={1,1,1},from={0};
    Matrix rotate=MatrixIdentity();
    switch(type) {
        case 1:
            scale=Vector3Scale(Vector3One(),size.x*.75f);center.y=max.y;break;
        case 2:
            scale=Vector3Scale(Vector3One(),size.x*1.5f);center.y=max.y-size.y*.32f;break;
        case 3:
            scale=(Vector3){size.x*.65f,size.y*.83f,size.z*.65f};center.y+=size.y*.26f;break;
        case 4:
            scale=Vector3Scale((Vector3){size.x*1.12f/1.28793f,size.x*1.12f/1.28793f,size.z*1.07f/1.0158f},.92f);
            center.y=max.y-size.y*.27f;center.z+=.1781f*scale.z;break;
        default: {
            float low[3],high[3];
            if (!ep_model_bounds(file,low,high)) return;
            Vector3 delta=Vector3Subtract(vec3(high),vec3(low));
            float denom=part==0?fmaxf(delta.x,fmaxf(delta.z,delta.y*.5f)):fmaxf(delta.x,fmaxf(delta.y,delta.z));
            if (!isfinite(denom)||denom<.000001f) return;
            float factor=(part==0?size.x:size.y)*1.1f/denom;
            scale=Vector3Scale(vec3(fit+6),factor);
            from=Vector3Scale(Vector3Add(vec3(low),vec3(high)),-.5f);
            rotate=MatrixRotateXYZ(Vector3Scale(vec3(fit+3),DEG2RAD));
            if (part==0) center.y=max.y-size.y*.2f+delta.y*scale.y*.5f;
            center=Vector3Add(center,Vector3Scale(vec3(fit),units));
        }
    }
    Matrix local=compose(placement(center,rotate,scale),MatrixTranslate(from.x,from.y,from.z));
    draw_attachment(file,compose(read_matrix(bone),local));
}

static Matrix cola_grip(int drinking) {
    // epikcola-config.js uses a right/up/-forward basis.
    Vector3 right=drinking?(Vector3){1,0,0}:(Vector3){.217f,0,-.976f};
    Vector3 up=drinking?(Vector3){0,.651f,-.759f}:(Vector3){0,1,0};
    Vector3 back=drinking?(Vector3){0,.759f,.651f}:(Vector3){.976f,0,.217f};
    Vector3 p=drinking?(Vector3){1.5f,-.5f,.3f}:(Vector3){.03f,0,0};
    right=Vector3Normalize(right);up=Vector3Normalize(up);back=Vector3Normalize(back);
    return (Matrix){right.x,up.x,back.x,p.x,right.y,up.y,back.y,p.y,right.z,up.z,back.z,p.z,0,0,0,1};
}

// The browser uses the actual animated right shoulder for weapons and a
// second torso mount for a playing boombox whose owner has put it away.
void ep_held_tools(unsigned slot,const float *hand,const float *torso,const float *hold_quaternion,
                   const float *grip,int radio_playing,int drinking,int first_person) {
    if ((slot==0 || (slot>=8&&slot<=10) || slot>12) && (!radio_playing || first_person)) return;
    if (first_person) {
        extern void rlDrawRenderBatchActive(void);
        extern void *rlGetProcAddress(const char *name);
        typedef void (*ClearDepthBuffer)(unsigned);
        static ClearDepthBuffer clear=NULL;
        if (!clear) clear=(ClearDepthBuffer)rlGetProcAddress("glClear");
        rlDrawRenderBatchActive();
        if (clear) clear(0x00000100u); // GL_DEPTH_BUFFER_BIT, first-person-tools.js
    }
    char filename[4096];
    if (slot!=11 && radio_playing && !first_person) {
        snprintf(filename,sizeof(filename),"%s/gear/11.glb",asset_root);
        Matrix back=placement((Vector3){0,.5f,-.8f},MatrixIdentity(),Vector3Scale(Vector3One(),1.9f));
        draw_attachment(filename,compose(read_matrix(torso),back));
    }
    if (!slot || slot>12 || (slot>=8 && slot<=10)) return;
    Matrix local;
    if (slot==11 || slot==12) {
        Quaternion hold={hold_quaternion[0],hold_quaternion[1],hold_quaternion[2],hold_quaternion[3]};
        Quaternion turn=QuaternionFromAxisAngle((Vector3){0,1,0},slot==11?PI/2:PI);
        Matrix rotation=QuaternionToMatrix(QuaternionMultiply(QuaternionInvert(hold),turn));
        if (slot==11) local=placement((Vector3){-.5f,-.5f,1.64f},rotation,Vector3Scale(Vector3One(),2));
        else local=compose(placement((Vector3){-.5f,-1.5f,0},rotation,Vector3One()),MatrixInvert(cola_grip(drinking)));
    } else {
        Quaternion q={grip[3],grip[4],grip[5],grip[6]};
        local=placement(vec3(grip),QuaternionToMatrix(q),Vector3Scale(Vector3One(),grip[7]));
    }
    Matrix world=compose(read_matrix(hand),local);
    if (slot==4) {
        DrawSphereEx(Vector3Transform(Vector3Zero(),world),Vector3Length((Vector3){world.m0,world.m1,world.m2}),16,24,(Color){196,40,28,255});
        return;
    }
    snprintf(filename,sizeof(filename),"%s/gear/%u.glb",asset_root,slot);
    draw_attachment(filename,world);
}
