#include "platform.h"
#include "safe_chat.h"
#include <math.h>

int ep_safe_child(int parent, int ordinal);
int ep_safe_parent(int index);

typedef struct { float left, top, width; int rows; } Layout;
static Layout layout(float w, float h) {
    const int rows = (int)fmaxf(1, fminf(14, floorf((h - 180) / 28)));
    Layout panel = {8, h - 108 - (rows + 2) * 28, fminf(304, w - 16), rows};
    return panel;
}
static int inside(float x, float y, float left, float top, float w, float h) {
    return x >= left && x < left+w && y >= top && y < top+h;
}
int ep_safe_contains(const EpSafeMenu *menu, float w, float h, float x, float y) {
    Layout p = layout(w,h);
    return inside(x,y,8,h-102,100,28) || (menu->parent != EP_SAFE_CLOSED &&
        inside(x,y,p.left,p.top,p.width,(p.rows+2)*28));
}
int ep_safe_draw(EpSafeMenu *menu, float w, float h) {
    if (ep_button(2200,8,h-102,100,28,"Safe Chat",1)) {
        menu->parent = menu->parent == EP_SAFE_CLOSED ? EP_SAFE_ROOT : EP_SAFE_CLOSED;
        menu->first = 0;
    }
    if (menu->parent == EP_SAFE_CLOSED) return -1;
    Layout p = layout(w,h);
    ep_rect(p.left,p.top,p.width,(p.rows+2)*28,0x242424ef);
    if (menu->parent != EP_SAFE_ROOT && ep_button(2201,p.left,p.top,58,27,"Back",1)) {
        menu->parent = ep_safe_parent(menu->parent);
        menu->first = 0;
        return -1;
    }
    for (int row=0; row<p.rows; ++row) {
        int index = ep_safe_child(menu->parent,menu->first+row);
        if (index < 0) break;
        float top = p.top + (row+1)*28;
        int more = ep_safe_child(index,0) >= 0;
        float width = p.width - (more ? 36 : 0);
        if (ep_button(2230+row,p.left,top,width,27,ep_safe_name(ep_safe_id(index)),1)) {
            menu->parent = EP_SAFE_CLOSED;
            menu->first = 0;
            return index;
        }
        if (more && ep_button(2250+row,p.left+width,top,36,27,">",1)) {
            menu->parent = index;
            menu->first = 0;
            return -1;
        }
    }
    float top = p.top+(p.rows+1)*28;
    if (menu->first && ep_button(2202,p.left,top,68,27,"Previous",1))
        menu->first -= p.rows < menu->first ? p.rows : menu->first;
    if (ep_safe_child(menu->parent,menu->first+p.rows)>=0 &&
        ep_button(2203,p.left+p.width-60,top,60,27,"Next",1))
        menu->first += p.rows;
    return -1;
}
