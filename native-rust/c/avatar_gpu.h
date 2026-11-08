#ifndef EPIK_AVATAR_GPU_H
#define EPIK_AVATAR_GPU_H
#include <stdint.h>
#include "raylib.h"

// The Rust worker owns the input bytes until these calls return. Handles and
// material maps are created, used, evicted and freed only on the GL thread.
typedef struct AvatarGpuModel AvatarGpuModel;
typedef struct {
    float p[3], normal[3], uv[2], uv2[2], tangent[4];
    unsigned char color[4];
} AvatarVertex;
typedef struct {
    unsigned char color[4], emission[4];
    float metallic, roughness;
    int maps[6]; // slots are the first six raylib MaterialMapIndex values
} AvatarMaterial;
Texture2D ep_gpu_texture(const unsigned char *rgba,int w,int h,int levels,int apparel,uint64_t key);
AvatarGpuModel *ep_gpu_model_new(int meshes,int materials,int textures);
int ep_gpu_model_texture(AvatarGpuModel *model,int index,const unsigned char *rgba,int w,int h,uint64_t key);
int ep_gpu_model_mesh(AvatarGpuModel *model,int index,int material,int flags,const AvatarVertex *vertices,int count,uint64_t key);
void ep_gpu_model_finish(AvatarGpuModel *model,const AvatarMaterial *materials);
Model *ep_gpu_model_value(AvatarGpuModel *model);
void ep_gpu_model_free(AvatarGpuModel *model,int context_ok);

void ep_avatar_assets_init(const char *root);
void ep_avatar_assets_close(void);
Texture2D ep_avatar_cached_texture(const char *path,int apparel);
Model *ep_avatar_cached_model(const char *path,uint64_t *key,uint64_t *serial);
int ep_avatar_cached_bounds(const char *path,float *low,float *high);
#endif
