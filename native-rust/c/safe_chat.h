#ifndef EPIK_SAFE_CHAT_H
#define EPIK_SAFE_CHAT_H
enum { EP_SAFE_CLOSED = -2, EP_SAFE_ROOT = -1 };
typedef struct { int parent, first; } EpSafeMenu;
const char *ep_safe_name(const char *id);
const char *ep_safe_id(int index);
int ep_safe_contains(const EpSafeMenu *menu, float w, float h, float x, float y);
int ep_safe_draw(EpSafeMenu *menu, float w, float h);
#endif
