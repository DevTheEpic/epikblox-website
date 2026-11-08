#ifndef EPIK_INPUT_EDGES_H
#define EPIK_INPUT_EDGES_H
#include "raylib.h"

enum { EP_MOD_SHIFT = 1, EP_MOD_CONTROL = 2, EP_MOD_ALT = 4, EP_MOD_SUPER = 8 };

void ep_input_edges_init(void);
void ep_input_edges_close(void);
void ep_input_edges_poll(int focused);
void ep_input_edges_clear(void);
int ep_mouse_pressed(int button);
int ep_mouse_mods(int button);
Vector2 ep_pointer_position(void);
int ep_key_pressed(int key);
int ep_key_mods(int key);
static inline int ep_key_chord(int key, int mods) {
    return ep_key_pressed(key) && (ep_key_mods(key) & mods) == mods;
}
#endif
