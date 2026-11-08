#ifndef EPIK_PLACE_LIGHTING_H
#define EPIK_PLACE_LIGHTING_H
#include "raylib.h"
typedef struct {
    float position[3],range, direction[3],kind, color[3],intensity, tangent[3],angle, width,height,shadows,padding;
} EpPlaceLight;
void ep_light_set_sun(Vector3 direction);
int ep_light_quality(void);
void ep_light_set_quality(int value);
void ep_light_profile(const char *folder);
int ep_light_begin(const EpPlaceLight *lights,int count,const float *eye,const float *forward);
void ep_light_tile(int index,float *clipPlanes);
bool ep_shadow_bounds(BoundingBox box);
void ep_light_finish(void);
void ep_light_close(void);
Material *ep_light_depth_material(int single);
void ep_light_bind(Material *material);
void ep_light_material(float roughness,float metalness);
void ep_light_preview(void);
#endif
