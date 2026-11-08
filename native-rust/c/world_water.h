#ifndef EPIK_WORLD_WATER_H
#define EPIK_WORLD_WATER_H

int ep_water_init(const char *assets);
int ep_water_build(int columns, int rows, float cell, const float *origin,
                   const float *heights, float level, int revival, int heightfield);
void ep_water_environment(const float *eye, const float *sun, float daylight,
                          float depth, float level, float dt);
int ep_water_underwater(void);
void ep_water_draw(void);
void ep_water_reset(void);
void ep_water_close(void);

#endif
