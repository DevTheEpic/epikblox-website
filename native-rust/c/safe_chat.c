// The browser and server exchange phrase IDs. Keep the same labels in native chat.
#include "safe_chat.h"
#include <stddef.h>
#include <string.h>

typedef struct { const char *id, *text; int parent; } Phrase;
static const Phrase phrases[] = {
#include "safe_chat_tree.inc"
};
static const int phrase_count = sizeof(phrases) / sizeof(phrases[0]);

const char *ep_safe_id(int index) {
    return index >= 0 && index < phrase_count ? phrases[index].id : NULL;
}
const char *ep_safe_name(const char *id) {
    if (id) for (int i = 0; i < phrase_count; ++i)
        if (strcmp(phrases[i].id, id) == 0) return phrases[i].text;
    return NULL;
}
int ep_safe_child(int parent, int ordinal) {
    for (int i = 0; i < phrase_count; ++i)
        if (phrases[i].parent == parent && ordinal-- == 0) return i;
    return -1;
}
int ep_safe_parent(int index) {
    return ep_safe_id(index) ? phrases[index].parent : EP_SAFE_ROOT;
}
