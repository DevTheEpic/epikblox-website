#include "input_edges.h"
#include "source_editor.h"
#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#define ROW_HEIGHT 20
#define COLUMN_WIDTH 9
#define GUTTER_WIDTH 43
#define PADDING 5

typedef struct { int row, column; } Position;
static struct {
    int top, left, preferred_column, last_caret, last_length;
    bool dragging, active;
} view;

static int clamp(int n, int lo, int hi) {
    if (n < lo) return lo;
    return n > hi ? hi : n;
}

static int next(const char *s, int off, int end) {
    if (off < end) off++;
    while (off < end && ((unsigned char)s[off] & 0xc0) == 0x80) off++;
    return off;
}

static Position where(const char *s, int off) {
    Position p = {0};
    for (int i = 0; i < off; i = next(s, i, off)) {
        if (s[i] == '\n') { p.row++; p.column = 0; }
        else p.column++;
    }
    return p;
}

// Clamps to the last character on a short line, keeping UTF-8 intact.
static int offset(const char *s, int end, int row, int column) {
    int i = 0;
    while (row > 0 && i < end) {
        if (s[i++] == '\n') row--;
    }
    while (column > 0 && i < end && s[i] != '\n') {
        i = next(s, i, end);
        column--;
    }
    return i;
}

static int visible_rows(Rectangle r) { return fmaxf(1, floorf((r.height - PADDING * 2) / ROW_HEIGHT)); }
static int visible_columns(Rectangle r) { return fmaxf(1, floorf((r.width - GUTTER_WIDTH - PADDING * 2) / COLUMN_WIDTH)); }
static bool pressed(int key) { return ep_key_pressed(key) || IsKeyPressedRepeat(key); }

void ep_source_input(const char *s, int length, int *caret, int *anchor,
                     Rectangle r, Vector2 mouse, bool hovered, bool active) {
    int rows = visible_rows(r);
    int last_row = where(s, length).row;
    int max_top = last_row + 1 > rows ? last_row + 1 - rows : 0;
    if (!active && view.active) view.dragging = false;
    if (!active && length != view.last_length) view.top = view.left = 0;
    if (hovered) {
        int scroll = (int)roundf(GetMouseWheelMove() * 3);
        if (IsKeyDown(KEY_LEFT_SHIFT) || IsKeyDown(KEY_RIGHT_SHIFT)) {
            int longest = 0, width = 0;
            for (int pos=0; pos < length; pos=next(s,pos,length)) {
                width = s[pos] == '\n' ? 0 : width + 1;
                if (width > longest) longest = width;
            }
            int max_left = longest + 1 - visible_columns(r);
            view.left = clamp(view.left-scroll,0,max_left > 0 ? max_left : 0);
        } else view.top -= scroll;
    }
    view.top = clamp(view.top, 0, max_top);
    if (!active) return;
    bool click = hovered && ep_mouse_pressed(MOUSE_BUTTON_LEFT);
    if (click) view.dragging = true;
    if (view.dragging && (click || IsMouseButtonDown(MOUSE_BUTTON_LEFT))) {
        int row = (int)floorf((mouse.y - r.y - PADDING) / ROW_HEIGHT) + view.top;
        int col = (int)floorf((mouse.x - r.x - GUTTER_WIDTH - PADDING) / COLUMN_WIDTH + .5f) + view.left;
        *caret = offset(s, length, clamp(row, 0, last_row), col < 0 ? 0 : col);
        if (click && !(ep_mouse_mods(MOUSE_BUTTON_LEFT) & EP_MOD_SHIFT)) *anchor = *caret;
        view.preferred_column = where(s, *caret).column;
    } else {
        view.dragging = false;
    }
    Position p = where(s, *caret);
    const int keys[] = {KEY_UP,KEY_DOWN,KEY_PAGE_UP,KEY_PAGE_DOWN,KEY_HOME,KEY_END};
    int key = KEY_NULL;
    for (size_t i=0; i<sizeof(keys)/sizeof(keys[0]); i++) {
        if (pressed(keys[i])) { key=keys[i]; break; }
    }
    if (key == KEY_NULL) return;
    int mods = ep_key_mods(key);
    if (key == KEY_HOME) {
        *caret = (mods & EP_MOD_CONTROL) ? 0 : offset(s, length, p.row, 0);
    } else if (key == KEY_END) {
        *caret = (mods & EP_MOD_CONTROL) ? length : offset(s, length, p.row, length);
    } else {
        int step = key==KEY_UP || key==KEY_PAGE_UP ? -1 : 1;
        if (key==KEY_PAGE_UP || key==KEY_PAGE_DOWN) step *= rows;
        if (view.last_caret != *caret || !view.active) view.preferred_column = p.column;
        *caret = offset(s, length, clamp(p.row + step, 0, last_row), view.preferred_column);
    }
    if (!(mods & EP_MOD_SHIFT)) *anchor = *caret;
}

enum Token { PLAIN, KEYWORD, EVENT, PROPERTY, LITERAL, COMMENT };
static bool word(unsigned char c) { return isalnum(c) || c == '_' || c == '-'; }
static bool equals(const char *s, int n, const char *word) {
    return (int)strlen(word) == n && memcmp(s, word, (size_t)n) == 0;
}
static int token(const char *s, int end, int start, enum Token *kind) {
    int i = start + 1;
    *kind = PLAIN;
    if (s[start] == '"') {
        *kind = LITERAL;
        while (i < end && s[i] != '\n') {
            if (s[i] == '\\' && i + 1 < end && s[i + 1] != '\n') { i += 2; continue; }
            if (s[i++] == '"') break;
        }
    } else if (s[start] == '/' && i < end && s[i] == '/') {
        *kind = COMMENT;
        while (i < end && s[i] != '\n') i++;
    } else if (word((unsigned char)s[start])) {
        while (i < end && word((unsigned char)s[i])) i++;
        const char *w = s + start;
        int n = i - start;
        if (equals(w,n,"on") || equals(w,n,"if") || equals(w,n,"set") || equals(w,n,"show")) *kind = KEYWORD;
        else if (equals(w,n,"PlayerAdded") || equals(w,n,"PlayerRemoving") || equals(w,n,"LocalPlayerAdded")) *kind = EVENT;
        else if (equals(w,n,"Color") || equals(w,n,"players")) *kind = PROPERTY;
        else if (isdigit((unsigned char)s[start])) *kind = LITERAL;
    } else i = next(s, start, end);
    return i;
}

static Color ink(enum Token kind, bool dark) {
    static const Color light[] = {{32,36,41,255},{125,45,142,255},{0,82,145,255},{110,64,18,255},{15,112,80,255},{90,102,112,255}};
    static const Color night[] = {{229,234,240,255},{223,160,244,255},{118,202,255,255},{241,196,128,255},{143,223,179,255},{156,168,180,255}};
    return dark ? night[kind] : light[kind];
}

void ep_source_draw(const char *s, int length, int caret, int anchor,
                    Rectangle r, Font font, bool dark, bool active) {
    int rows = visible_rows(r), columns = visible_columns(r);
    Position p = where(s, active ? caret : 0);
    if (active && (caret != view.last_caret || length != view.last_length || !view.active)) {
        view.top = clamp(view.top, p.row - rows + 1 > 0 ? p.row - rows + 1 : 0, p.row);
        view.left = clamp(view.left, p.column - columns + 1 > 0 ? p.column - columns + 1 : 0, p.column);
        if (!pressed(KEY_UP) && !pressed(KEY_DOWN) && !pressed(KEY_PAGE_UP) && !pressed(KEY_PAGE_DOWN)) view.preferred_column = p.column;
    }
    view.last_caret = caret;
    view.last_length = length;
    view.active = active;
    float x = r.x + GUTTER_WIDTH + PADDING;
    DrawRectangleRec((Rectangle){r.x+1,r.y+1,GUTTER_WIDTH-2,r.height-2}, dark ? (Color){38,41,46,255} : (Color){237,240,243,255});
    int line_count = where(s,length).row + 1;
    if (line_count > rows) {
        float span = r.height - 4;
        float thumb = fmaxf(10,span*rows/line_count);
        float bar_y = r.y + 2 + (span-thumb)*view.top/(line_count-rows);
        DrawRectangleRec((Rectangle){r.x+r.width-4,bar_y,2,thumb},ink(COMMENT,dark));
    }
    int i = offset(s, length, view.top, 0);
    int lo = caret < anchor ? caret : anchor, hi = caret > anchor ? caret : anchor;
    for (int row = 0; row < rows; row++) {
        float y = r.y + PADDING + row * ROW_HEIGHT;
        char number[12];
        snprintf(number,sizeof(number),"%d",view.top + row + 1);
        DrawTextEx(font, number, (Vector2){x - 10 - MeasureTextEx(font,number,14,0).x,y+2}, 14, 0, ink(COMMENT,dark));
        int col = 0;
        while (i < length && s[i] != '\n') {
            enum Token kind;
            int end = token(s, length, i, &kind);
            while (i < end) {
                int count;
                int cp = GetCodepointNext(s+i,&count);
                float dx = x + (col - view.left) * COLUMN_WIDTH;
                if (col >= view.left && col < view.left + columns) {
                    if (active && lo <= i && i < hi) DrawRectangleRec((Rectangle){dx,y,COLUMN_WIDTH,ROW_HEIGHT},dark ? (Color){51,75,104,255} : (Color){193,219,246,255});
                    DrawTextCodepoint(font,cp,(Vector2){dx,y+1},16,ink(kind,dark));
                }
                i = next(s,i,length);
                col++;
            }
        }
        if (active && p.row == view.top + row && p.column >= view.left && p.column <= view.left+columns && fmod(GetTime(),1.) < .65)
            DrawRectangleRec((Rectangle){x+(p.column-view.left)*COLUMN_WIDTH,y,1.5f,ROW_HEIGHT-1},ink(PLAIN,dark));
        if (i == length) break;
        i++;
    }
}
