#ifndef EPIK_WORLD_EFFECTS_H
#define EPIK_WORLD_EFFECTS_H
#include <stdint.h>

void ep_world_projectile(int kind, const float *position, const float *velocity, uint32_t color);
void ep_world_burst(const float *position, const float *eye, const float *target, float age, float radius);
void ep_world_paint(const float *position, uint32_t color, uint32_t seed);
void ep_world_shield_load(const char *glow, const char *vortex);
void ep_world_shield(const float *feet, const float *eye, const float *target);
void ep_world_effects_close(void);
#endif
