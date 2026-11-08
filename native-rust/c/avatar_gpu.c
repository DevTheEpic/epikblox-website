#include "avatar_gpu.h"
#include "ep_diagnostics.h"
#include "platform.h"
#include "raymath.h"
#include <stdlib.h>
#include <string.h>

struct AvatarGpuModel {
    Model model;
    Texture2D *owned_images;
    int image_count;
};

Texture2D ep_gpu_texture(const unsigned char *rgba,int w,int h,int levels,int apparel,uint64_t key) {
    ep_diag_drawing_asset(key);
    ep_gl_check_asset("texture_gl_prior",key);
    Image image={(void*)rgba,w,h,levels,PIXELFORMAT_UNCOMPRESSED_R8G8B8A8};
    Texture2D texture=LoadTextureFromImage(image);
    if (texture.id && apparel) {
        SetTextureFilter(texture,TEXTURE_FILTER_TRILINEAR);
        SetTextureFilter(texture,TEXTURE_FILTER_ANISOTROPIC_4X);
        SetTextureWrap(texture,TEXTURE_WRAP_CLAMP);
    }
    if (ep_gl_check_asset("texture_gl_error",key) && texture.id) {
        UnloadTexture(texture);
        ep_diag_drawing_asset(0);
        return (Texture2D){0};
    }
    ep_diag_drawing_asset(0);
    return texture;
}

AvatarGpuModel *ep_gpu_model_new(int meshes,int materials,int images) {
    AvatarGpuModel *out=calloc(1,sizeof(*out));
    if (!out) return NULL;
    out->model.transform=MatrixIdentity();
    // UnloadModel uses raylib's allocator for its own arrays.
    out->model.meshes=MemAlloc((unsigned)(meshes*sizeof(Mesh)));
    out->model.meshMaterial=MemAlloc((unsigned)(meshes*sizeof(int)));
    out->model.materials=MemAlloc((unsigned)(materials*sizeof(Material)));
    out->owned_images=images?calloc(images,sizeof(Texture2D)):NULL;
    if (!out->model.meshes || !out->model.materials || !out->model.meshMaterial || (images&&!out->owned_images)) {
        MemFree(out->model.meshes);MemFree(out->model.meshMaterial);MemFree(out->model.materials);
        free(out->owned_images);free(out);return NULL;
    }
    memset(out->model.meshes,0,(size_t)meshes*sizeof(Mesh));
    memset(out->model.meshMaterial,0,(size_t)meshes*sizeof(int));
    memset(out->model.materials,0,(size_t)materials*sizeof(Material));
    out->model.meshCount=meshes;out->model.materialCount=materials;out->image_count=images;
    for (int i=0;i<materials;i++) {
        out->model.materials[i]=LoadMaterialDefault();
        if (!out->model.materials[i].maps) {ep_gpu_model_free(out,1);return NULL;}
    }
    return out;
}
int ep_gpu_model_texture(AvatarGpuModel *model,int index,const unsigned char *rgba,int w,int h,uint64_t key) {
    if (!model || index<0 || index>=model->image_count) return 0;
    model->owned_images[index]=ep_gpu_texture(rgba,w,h,1,0,key);
    return model->owned_images[index].id!=0;
}
int ep_gpu_model_mesh(AvatarGpuModel *model,int index,int material,int flags,const AvatarVertex *vertices,int count,uint64_t key) {
    if (!model || index<0 || index>=model->model.meshCount || material<0 || material>=model->model.materialCount || count<=0 || count>12288 || count%3) return 0;
    Mesh *mesh=&model->model.meshes[index];
    model->model.meshMaterial[index]=material;
    mesh->vertexCount=count;mesh->triangleCount=count/3;
    mesh->vertices=MemAlloc(count*3*sizeof(float));
    if (flags&1) mesh->normals=MemAlloc(count*3*sizeof(float));
    if (flags&2) mesh->texcoords=MemAlloc(count*2*sizeof(float));
    if (flags&4) mesh->colors=MemAlloc(count*4);
    if (flags&8) mesh->texcoords2=MemAlloc(count*2*sizeof(float));
    if (flags&16) mesh->tangents=MemAlloc(count*4*sizeof(float));
    if (!mesh->vertices || ((flags&1)&&!mesh->normals) || ((flags&2)&&!mesh->texcoords) ||
        ((flags&4)&&!mesh->colors) || ((flags&8)&&!mesh->texcoords2) || ((flags&16)&&!mesh->tangents)) return 0;
    for (int i=0;i<count;i++) {
        memcpy(mesh->vertices+3*i,vertices[i].p,3*sizeof(float));
        if (mesh->normals) memcpy(mesh->normals+3*i,vertices[i].normal,3*sizeof(float));
        if (mesh->texcoords) memcpy(mesh->texcoords+2*i,vertices[i].uv,2*sizeof(float));
        if (mesh->colors) memcpy(mesh->colors+4*i,vertices[i].color,4);
        if (mesh->texcoords2) memcpy(mesh->texcoords2+2*i,vertices[i].uv2,2*sizeof(float));
        if (mesh->tangents) memcpy(mesh->tangents+4*i,vertices[i].tangent,4*sizeof(float));
    }
    ep_diag_drawing_asset(key);
    ep_gl_check_asset("mesh_gl_prior",key);
    UploadMesh(mesh,false);
    const int valid=!ep_gl_check_asset("mesh_gl_error",key) && mesh->vboId && mesh->vboId[0]!=0;
    ep_diag_drawing_asset(0);
    return valid;
}
void ep_gpu_model_finish(AvatarGpuModel *model,const AvatarMaterial *input) {
    for (int i=0;i<model->model.materialCount;i++) {
        MaterialMap *maps=model->model.materials[i].maps;
        memcpy(&maps[MATERIAL_MAP_ALBEDO].color,input[i].color,4);
        memcpy(&maps[MATERIAL_MAP_EMISSION].color,input[i].emission,4);
        maps[MATERIAL_MAP_METALNESS].value=input[i].metallic;
        maps[MATERIAL_MAP_ROUGHNESS].value=input[i].roughness;
        for (int j=0;j<6;j++) {
            int image=input[i].maps[j];
            if (image>=0 && image<model->image_count) maps[j].texture=model->owned_images[image];
        }
    }
}
Model *ep_gpu_model_value(AvatarGpuModel *model) {return model?&model->model:NULL;}
void ep_gpu_model_free(AvatarGpuModel *model,int context_ok) {
    if (!model) return;
    // Raylib intentionally leaves every material's textures alive in UnloadModel.
    // An image shared by several materials has exactly one entry in owned_images.
    if (context_ok) {
        for (int i=0;i<model->image_count;i++) if (model->owned_images[i].id) UnloadTexture(model->owned_images[i]);
        UnloadModel(model->model);
    } else {
        // The graphics context was lost; discard CPU ownership without issuing
        // GPU deletes in a different context or touching invalid driver state.
        Model m=model->model;
        for (int i=0;i<m.meshCount;i++) {
            Mesh mesh=m.meshes[i];
            MemFree(mesh.vertices);MemFree(mesh.normals);MemFree(mesh.texcoords);
            MemFree(mesh.texcoords2);MemFree(mesh.colors);MemFree(mesh.tangents);MemFree(mesh.vboId);
        }
        for (int i=0;i<m.materialCount;i++) MemFree(m.materials[i].maps);
        MemFree(m.meshes);MemFree(m.meshMaterial);MemFree(m.materials);
    }
    free(model->owned_images);free(model);
}
