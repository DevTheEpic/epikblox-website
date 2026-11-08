#pragma once

#include "raylib.h"

void ep_source_input(const char *source, int length, int *caret, int *anchor,
                     Rectangle bounds, Vector2 mouse, bool hovered, bool active);
void ep_source_draw(const char *source, int length, int caret, int anchor,
                    Rectangle bounds, Font font, bool dark, bool active);
