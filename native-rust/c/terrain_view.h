#ifndef EPIK_TERRAIN_VIEW_H
#define EPIK_TERRAIN_VIEW_H
#include "raylib.h"

// World-space bounds tested against the actual projection of the current 3D pass.
bool ep_terrain_visible(BoundingBox box);
#endif
