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
static struct {char path[4096];Model model;unsigned long used;} models[48];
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
        if(models[index].model.meshCount)UnloadModel(models[index].model);memset(&models[index],0,sizeof(models[index]));snprintf(models[index].path,4096,"%s",path);models[index].model=LoadModel(path);
    }models[index].used=++tick;return models[index].model.meshCount?&models[index].model:NULL;
}
void ep_avatar_init(const char *assets){snprintf(asset_root,sizeof(asset_root),"%s",assets);char path[4096];const char *files[]={"shirt-template.png","classic-shirt-template.png"};for(int i=0;i<2;i++){snprintf(path,sizeof(path),"%s/%s",assets,files[i]);if(FileExists(path)){guides[i]=LoadImage(path);if(guides[i].data&&(guides[i].width!=585||guides[i].height!=559)){UnloadImage(guides[i]);guides[i]=(Image){0};}if(guides[i].data)ImageFormat(&guides[i],PIXELFORMAT_UNCOMPRESSED_R8G8B8A8);}}}
void ep_avatar_close(void){for(int i=0;i<64;i++)if(textures[i].texture.id)UnloadTexture(textures[i].texture);for(int i=0;i<48;i++)if(models[i].model.meshCount)UnloadModel(models[i].model);for(int i=0;i<2;i++)if(guides[i].data)UnloadImage(guides[i]);if(preview.id)UnloadRenderTexture(preview);}
void ep_avatar(int mesh,const float *matrix,unsigned int tint,int part,const char *face,const char *top,const char *bottom,const char *tshirt){
    char path[4096];snprintf(path,sizeof(path),"%s/%s",asset_root,part==0?"face.png":"avatar-logo.png");Texture2D ink=texture(face&&face[0]&&part==0?face:path,0),shirt=texture(top,1),pants=texture(bottom,1),tee=texture(tshirt,0);
    ep_skin_draw(mesh,matrix,tint,part,(shirt.id?1:0)|(pants.id?2:0)|(tee.id?4:0),ink,shirt,pants,tee);
}
int ep_avatar_bounds(int mesh,float *low,float *high){Mesh *m=ep_mesh_data(mesh);if(!m)return 0;BoundingBox b=GetMeshBoundingBox(*m);memcpy(low,&b.min,12);memcpy(high,&b.max,12);return 1;}
int ep_model_bounds(const char *path,float *low,float *high){Model *m=model(path);if(!m)return 0;BoundingBox b=GetModelBoundingBox(*m);memcpy(low,&b.min,12);memcpy(high,&b.max,12);return 1;}
void ep_attachment(const char *path,const float *p){Model *m=model(path);if(!m)return;Matrix before=m->transform;Matrix transform={p[0],p[4],p[8],p[12],p[1],p[5],p[9],p[13],p[2],p[6],p[10],p[14],p[3],p[7],p[11],p[15]};m->transform=MatrixMultiply(before,transform);DrawModel(*m,(Vector3){0,0,0},1,WHITE);m->transform=before;}
void ep_preview_begin(float w,float h,const float *eye,const float *target,unsigned int color){
    float scale=ep_ui_pixel_scale();ep_ui_suspend();int width=(int)ceilf(w*scale),height=(int)ceilf(h*scale);if(!preview.id||preview.texture.width!=width||preview.texture.height!=height){if(preview.id)UnloadRenderTexture(preview);preview=LoadRenderTexture(width,height);}
    BeginTextureMode(preview);ClearBackground((Color){color>>24,(color>>16)&255,(color>>8)&255,color&255});Camera3D camera={.position={eye[0],eye[1],eye[2]},.target={target[0],target[1],target[2]},.up={0,1,0},.fovy=45,.projection=CAMERA_PERSPECTIVE};BeginMode3D(camera);
}
void ep_preview_end(float x,float y,float w,float h){EndMode3D();EndTextureMode();ep_ui_resume();DrawTexturePro(preview.texture,(Rectangle){0,0,(float)preview.texture.width,-(float)preview.texture.height},(Rectangle){x,y,w,h},(Vector2){0,0},0,WHITE);}
