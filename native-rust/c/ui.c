#include "input_edges.h"
#include "platform.h"
#include "source_editor.h"
#include "raylib.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define IMAGE_CACHE 128
#define FIELD_COUNT 64
static Font ui_font;
static int dark, enabled = 1, edit_id, caret, select_at, source_id;
static int fields[FIELD_COUNT], last_fields[FIELD_COUNT], field_count, last_count;
static Rectangle clip;
static int clipping;
typedef struct { Texture2D texture; char path[4096]; int round; unsigned long used; } Picture;
static Picture pictures[IMAGE_CACHE];
static unsigned long picture_tick;
static Texture2D navigation, currency;
// raylib's screen dimensions and mouse positions are already in logical window
// units. BeginMode2D replaces its screenScale matrix, so our camera uses physical
// framebuffer pixels per UI unit. Mouse and layout conversion use distinct ratios.
static float pixel_scale = 1.0f;
static Vector2 window_per_ui = {1.0f, 1.0f};
static int ui_mode;

static float desired_pixel_scale(void) {
    float scale = GetWindowScaleDPI().x;
    const char *override = getenv("EPIK_UI_SCALE");
    if (override) scale = (float)atof(override);
    return fminf(3.0f, fmaxf(1.0f, scale));
}

static float window_ratio(int logical, int physical, float pixels_per_ui) {
    if (logical < 1 || physical < 1) return 1.0f;
    return pixels_per_ui * (float)logical / (float)physical;
}

static Camera2D ui_camera(void) {
    Camera2D camera = {0};
    camera.zoom = pixel_scale;
    return camera;
}
float ep_ui_pixel_scale(void) { return pixel_scale; }

float ep_ui_scale_value(void) {
    return window_ratio(GetScreenWidth(), GetRenderWidth(), desired_pixel_scale());
}

void ep_ui_start(EpFrame *frame) {
    const int width = GetRenderWidth(), height = GetRenderHeight();
    pixel_scale = desired_pixel_scale();
    window_per_ui.x = window_ratio(GetScreenWidth(), width, pixel_scale);
    window_per_ui.y = window_ratio(GetScreenHeight(), height, pixel_scale);
    frame->width = (int)ceilf(width / pixel_scale);
    frame->height = (int)ceilf(height / pixel_scale);
    frame->mouse_x /= window_per_ui.x;
    frame->mouse_y /= window_per_ui.y;
    frame->dx /= window_per_ui.x;
    frame->dy /= window_per_ui.y;
    ui_mode = 1;
    BeginMode2D(ui_camera());
}
void ep_ui_finish(void) {
    if (ui_mode) EndMode2D();
    ui_mode = 0;
    pixel_scale = 1.0f;
    window_per_ui = (Vector2){1.0f, 1.0f};
}

static Vector2 ui_mouse(void) {
    Vector2 m = GetMousePosition();
    return (Vector2){m.x / window_per_ui.x, m.y / window_per_ui.y};
}
extern void ep_hud_assets(const char *assets);
void ep_ui_assets(const char *assets){
    ep_hud_assets(assets);
    char file[4096];const char *names[]={"navigation.png","currency.png"};Texture2D *outputs[]={&navigation,&currency};
    for(int i=0;i<2;i++){snprintf(file,sizeof(file),"%s/%s",assets,names[i]);Image image=LoadImage(file);if(image.data){ImageFormat(&image,PIXELFORMAT_UNCOMPRESSED_R8G8B8A8);unsigned char *p=image.data;for(int j=0;j<image.width*image.height;j++)p[j*4]=p[j*4+1]=p[j*4+2]=255;*outputs[i]=LoadTextureFromImage(image);SetTextureFilter(*outputs[i],TEXTURE_FILTER_BILINEAR);UnloadImage(image);}}
}

static Color color(unsigned int c) { return (Color){c >> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255}; }
static Color foreground(void) { return dark ? (Color){245,245,245,255} : (Color){25,25,25,255}; }
static Color background(void) { return dark ? (Color){16,16,16,255} : WHITE; }
static Color border(void) { return dark ? (Color){59,59,59,255} : (Color){211,211,211,255}; }
static Vector2 press_point(void) {
    Vector2 p = ep_pointer_position();
    return (Vector2){p.x / window_per_ui.x, p.y / window_per_ui.y};
}
static int hit_at(Rectangle r, Vector2 point) {
    return enabled && IsWindowFocused() && CheckCollisionPointRec(point,r) &&
        (!clipping || CheckCollisionPointRec(point,clip));
}
static int hit(Rectangle r) { return hit_at(r, ui_mouse()); }
static int left_press_in(Rectangle r) {
    return ep_mouse_pressed(MOUSE_BUTTON_LEFT) && hit_at(r, press_point());
}
int ep_ui_hover(float x,float y,float w,float h) { return hit((Rectangle){x,y,w,h}); }
static int previous_cp(const char *s,int n) { if(n>0) { n--; while(n>0 && ((unsigned char)s[n]&0xc0)==0x80)n--; } return n; }
static int next_cp(const char *s,int n,int length) { if(n<length) { n++; while(n<length && ((unsigned char)s[n]&0xc0)==0x80)n++; } return n; }
// BeginScissorMode rescales its arguments independently using monitor DPI.
// Clip using the same framebuffer transform as the draw calls, including F11.
extern void rlDrawRenderBatchActive(void);
extern void rlEnableScissorTest(void);
extern void rlScissor(int x, int y, int width, int height);
static void scaled_scissor(Rectangle r) {
    int left = (int)floorf(r.x * pixel_scale);
    int top = (int)floorf(r.y * pixel_scale);
    int right = (int)ceilf((r.x + r.width) * pixel_scale);
    int bottom = (int)ceilf((r.y + r.height) * pixel_scale);
    rlDrawRenderBatchActive();
    rlEnableScissorTest();
    rlScissor(left, GetRenderHeight() - bottom, right - left, bottom - top);
}
static void scissor(void) { if(clipping)scaled_scissor(clip); else EndScissorMode(); }

void ep_ui_init(const void *font) { ui_font=*(const Font *)font; enabled=1; clipping=0; edit_id=caret=select_at=0; }
void ep_ui_close(void) { for(int i=0;i<IMAGE_CACHE;i++){if(pictures[i].texture.id)UnloadTexture(pictures[i].texture);memset(&pictures[i],0,sizeof(Picture));}if(navigation.id)UnloadTexture(navigation);if(currency.id)UnloadTexture(currency); }
void ep_ui_theme(int value) { dark=value; }
void ep_ui_input(int value) { enabled=value; }
static int pointer_hand, previous_hand;
void ep_ui_finish_pointer(void) {
    if (previous_hand!=pointer_hand) {
        SetMouseCursor(pointer_hand ? MOUSE_CURSOR_POINTING_HAND : MOUSE_CURSOR_DEFAULT);
        previous_hand=pointer_hand;
    }
}
void ep_ui_begin(void) {
    pointer_hand=0;
    last_count=field_count;memcpy(last_fields,fields,(size_t)field_count*sizeof(int));field_count=0;
    if(ep_key_pressed(KEY_TAB) && last_count && (edit_id!=source_id || !source_id || (ep_key_mods(KEY_TAB)&EP_MOD_CONTROL))){
        int current=-1;
        for(int i=0;i<last_count;i++)if(last_fields[i]==edit_id)current=i;
        int direction=(ep_key_mods(KEY_TAB)&EP_MOD_SHIFT)?-1:1;
        edit_id=last_fields[(current+direction+last_count)%last_count];
        caret=select_at=0x7fffffff;
    }
}
void ep_ui_clip(float x,float y,float w,float h) { clip=(Rectangle){x,y,w,h};clipping=1;scissor(); }
void ep_ui_unclip(void) { clipping=0;EndScissorMode(); }
void ep_ui_suspend(void) {EndScissorMode();if(ui_mode)EndMode2D();}
void ep_ui_resume(void) {if(ui_mode)BeginMode2D(ui_camera());scissor();}
void ep_focus(int id) { edit_id=id;caret=select_at=0x7fffffff;while(GetCharPressed()>0){} }
float ep_measure(float size,const char *s) { return MeasureTextEx(ui_font,s,size,0).x; }
int ep_hit(float x,float y,float w,float h) {
    Rectangle bounds={x,y,w,h};
    if(hit(bounds)) pointer_hand=1;
    return left_press_in(bounds);
}

static int layout_label(float x,float y,float size,float width,const char *s,unsigned int tint,int draw) {
    if(width<=0)return 0;
    char line[2048];size_t n=strlen(s),start=0;int row=0;
    while(start<n && row<64){size_t end=start,last_space=start;int new_line=0;
        while(end<n && end-start<sizeof(line)-5){if(s[end]=='\n'){new_line=1;break;}size_t next=(size_t)next_cp(s,(int)end,(int)n);memcpy(line,s+start,next-start);line[next-start]=0;if(ep_measure(size,line)>width)break;if(s[end]==' ')last_space=end;end=next;}
        if(end<n&&!new_line&&last_space>start)end=last_space;
        if(end==start && !new_line)end=(size_t)next_cp(s,(int)start,(int)n);
        memcpy(line,s+start,end-start);line[end-start]=0;if(draw)DrawTextEx(ui_font,line,(Vector2){x,y+(float)row*(size+4)},size,0,color(tint));row++;start=end+(new_line?1:0);while(start<n&&s[start]==' ')start++;
    }
    return row;
}
void ep_label(float x,float y,float size,float width,const char *s,unsigned int tint){layout_label(x,y,size,width,s,tint,1);}
float ep_text_height(float size,float width,const char *s){return layout_label(0,0,size,width,s,0,0)*(size+4);}

static void centered(Rectangle r,const char *s,float size,Color tint) {
    Vector2 v=MeasureTextEx(ui_font,s,size,0);
    DrawTextEx(ui_font,s,(Vector2){r.x+(r.width-v.x)/2,r.y+(r.height-v.y)/2},size,0,tint);
}
int ep_button(int id,float x,float y,float w,float h,const char *s,int active) {
    (void)id;Rectangle r={x,y,w,h};int hover=active&&hit(r); if(hover)pointer_hand=1;
    Color bg=active?(Color){0,116,189,255}:(dark?(Color){52,52,52,255}:(Color){224,224,224,255});
    if(hover)bg=(Color){0,96,160,255};
    DrawRectangleRec(r,bg);centered(r,s,18,active?WHITE:(Color){130,130,130,255});
    return active && left_press_in(r);
}
int ep_outline(int id,float x,float y,float w,float h,const char *s,int active) {
    (void)id;Rectangle r={x,y,w,h};int hover=active&&hit(r); if(hover)pointer_hand=1;
    DrawRectangleRec(r,hover?(dark?(Color){40,40,40,255}:(Color){240,240,240,255}):background());DrawRectangleLinesEx(r,1,border());centered(r,s,18,active?foreground():(Color){130,130,130,255});return active && left_press_in(r);
}
int ep_link(int id,float x,float y,float w,float h,const char *s) {
    (void)id;Rectangle r={x,y,w,h};int hover=hit(r); if(hover)pointer_hand=1;
    if(hover)DrawRectangleRec(r,dark?(Color){38,38,38,255}:(Color){238,238,238,255});
    centered(r,s,18,foreground());return left_press_in(r);
}

static void erase_selection(char *s,int *length) {
    if(caret==select_at)return;int a=caret<select_at?caret:select_at,b=caret>select_at?caret:select_at;
    memmove(s+a,s+b,(size_t)(*length-b+1));*length-=b-a;caret=select_at=a;
}
static void insert(char *s,int *length,int capacity,const char *bytes,int n) {
    erase_selection(s,length);if(n<=0||*length+n>=capacity)return;
    memmove(s+caret+n,s+caret,(size_t)(*length-caret+1));memcpy(s+caret,bytes,(size_t)n);*length+=n;caret+=n;select_at=caret;
}
int ep_textbox(int id,float x,float y,float w,float h,char *s,int capacity,int flags) {
    Rectangle r={x,y,w,h};int length=(int)strlen(s);int secret=flags&1,multiline=flags&2;
    bool source=(flags&6)==6;
    if(source)source_id=id;
    if(enabled&&field_count<FIELD_COUNT)fields[field_count++]=id;
    if(left_press_in(r)){if(edit_id!=id || !source){edit_id=id;caret=select_at=length;}}
    int active=edit_id==id && enabled && IsWindowFocused();
    if (active) { caret=caret>length?length:caret; select_at=select_at>length?length:select_at; }
    if (source) {
        if (active) {
            while(caret>0 && ((unsigned char)s[caret]&0xc0)==0x80)caret--;
            while(select_at>0 && ((unsigned char)s[select_at]&0xc0)==0x80)select_at--;
        }
        Vector2 mouse = ep_mouse_pressed(MOUSE_BUTTON_LEFT) ? press_point() : ui_mouse();
        ep_source_input(s,length,&caret,&select_at,r,mouse,hit_at(r,mouse),active);
    }
    if(active){
        int ctrl=IsKeyDown(KEY_LEFT_CONTROL)||IsKeyDown(KEY_RIGHT_CONTROL);
        if(ep_key_chord(KEY_A,EP_MOD_CONTROL)){select_at=0;caret=length;}
        if(!secret&&(ep_key_chord(KEY_C,EP_MOD_CONTROL)||ep_key_chord(KEY_X,EP_MOD_CONTROL))&&caret!=select_at){int a=caret<select_at?caret:select_at,b=caret>select_at?caret:select_at;char copy[4097];int n=b-a;if(n>4096)n=4096;memcpy(copy,s+a,(size_t)n);copy[n]=0;SetClipboardText(copy);if(ep_key_chord(KEY_X,EP_MOD_CONTROL))erase_selection(s,&length);}
        if(ep_key_chord(KEY_V,EP_MOD_CONTROL)){const char *v=GetClipboardText();if(v){int n=(int)strlen(v);if(n>8192)n=8192;for(int p=0;p<n;){int next=next_cp(v,p,n);unsigned char first=(unsigned char)v[p];if(first>=32||(multiline&&first=='\n'))insert(s,&length,capacity,v+p,next-p);p=next;}}}
        if(ep_key_pressed(KEY_LEFT)||IsKeyPressedRepeat(KEY_LEFT)){caret=previous_cp(s,caret);if(!(ep_key_mods(KEY_LEFT)&EP_MOD_SHIFT))select_at=caret;}
        if(ep_key_pressed(KEY_RIGHT)||IsKeyPressedRepeat(KEY_RIGHT)){caret=next_cp(s,caret,length);if(!(ep_key_mods(KEY_RIGHT)&EP_MOD_SHIFT))select_at=caret;}
        if(!source&&ep_key_pressed(KEY_HOME)){caret=0;if(!(ep_key_mods(KEY_HOME)&EP_MOD_SHIFT))select_at=caret;}
        if(!source&&ep_key_pressed(KEY_END)){caret=length;if(!(ep_key_mods(KEY_END)&EP_MOD_SHIFT))select_at=caret;}
        if(ep_key_pressed(KEY_BACKSPACE)||IsKeyPressedRepeat(KEY_BACKSPACE)){if(caret!=select_at)erase_selection(s,&length);else if(caret){select_at=previous_cp(s,caret);erase_selection(s,&length);}}
        if(ep_key_pressed(KEY_DELETE)||IsKeyPressedRepeat(KEY_DELETE)){if(caret!=select_at)erase_selection(s,&length);else if(caret<length){select_at=next_cp(s,caret,length);erase_selection(s,&length);}}
        if(source && ep_key_pressed(KEY_TAB) && !(ep_key_mods(KEY_TAB)&EP_MOD_CONTROL))insert(s,&length,capacity,"  ",2);
        if(multiline&&ep_key_pressed(KEY_ENTER))insert(s,&length,capacity,"\n",1);
        int cp;while((cp=GetCharPressed())>0){if(cp>=32&&cp!=127&&!ctrl){int n=0;const char *utf=CodepointToUTF8(cp,&n);insert(s,&length,capacity,utf,n);}}
    }
    DrawRectangleRec(r,background());DrawRectangleLinesEx(r,1,active?foreground():border());
    char display[4096];const char *draw=s;int caret_position=caret;
    if(secret){int p=0,count=0,at=0;while(p<length&&count<4095){if(p<caret)at++;p=next_cp(s,p,length);display[count++]='*';}display[count]=0;draw=display;caret_position=at;}
    Rectangle inner=source?r:(Rectangle){x+10,y+4,w-20,h-8};if(clipping){float right=fminf(inner.x+inner.width,clip.x+clip.width),bottom=fminf(inner.y+inner.height,clip.y+clip.height);inner.x=fmaxf(inner.x,clip.x);inner.y=fmaxf(inner.y,clip.y);inner.width=fmaxf(0,right-inner.x);inner.height=fmaxf(0,bottom-inner.y);}
    scaled_scissor(inner);
    if (source) {
        ep_source_draw(s,length,caret,select_at,r,ui_font,dark,active);
    } else if(multiline){ep_label(x+10,y+8,18,w-20,draw,dark?0xf5f5f5ff:0x191919ff);}else{
        char prefix[4096];int n=caret_position;if(n<0)n=0;if(n>(int)strlen(draw))n=(int)strlen(draw);if(n>4095)n=4095;memcpy(prefix,draw,(size_t)n);prefix[n]=0;float before=ep_measure(19,prefix),offset=active?fmaxf(0,before-w+26):0;
        if(active&&select_at!=caret){char selected[4096];int low=caret<select_at?caret:select_at,high=caret>select_at?caret:select_at;if(secret){low=0;high=(int)strlen(draw);}if(high>4095)high=4095;if(low>high)low=high;memcpy(selected,draw,(size_t)low);selected[low]=0;float left=ep_measure(19,selected);memcpy(selected,draw,(size_t)high);selected[high]=0;float right=ep_measure(19,selected);DrawRectangleRec((Rectangle){x+10+left-offset,y+7,right-left,h-14},dark?(Color){70,70,70,255}:(Color){200,220,240,255});}
        DrawTextEx(ui_font,draw,(Vector2){x+10-offset,y+(h-19)/2},19,0,foreground());
        if(active&&fmod(GetTime(),1.0)<0.6)DrawRectangleRec((Rectangle){x+10+before-offset,y+8,1,h-16},foreground());
    }
    scissor();return active;
}

void ep_picture(const char *path,float x,float y,float w,float h,unsigned int tint,int round) {
    int cover=(round&4)!=0;round&=1;
    if(clipping && (x+w<=clip.x || x>=clip.x+clip.width || y+h<=clip.y || y>=clip.y+clip.height))return;
    int logo=strstr(path,"logo.png")!=NULL;
    int index=-1;unsigned long oldest=~0ul;
    for(int i=0;i<IMAGE_CACHE;i++){if(pictures[i].round==round&&!strcmp(path,pictures[i].path)){index=i;break;}}
    if(index<0){if(!FileExists(path))return;for(int i=0;i<IMAGE_CACHE;i++)if(pictures[i].used<oldest){oldest=pictures[i].used;index=i;}
        Picture *p=&pictures[index];if(p->texture.id)UnloadTexture(p->texture);memset(p,0,sizeof(*p));p->round=round;snprintf(p->path,sizeof(p->path),"%s",path);
        Image image=LoadImage(path);if(image.data){if(image.width<1||image.height<1||image.width>4096||image.height>4096){UnloadImage(image);return;}ImageFormat(&image,PIXELFORMAT_UNCOMPRESSED_R8G8B8A8);
            if(logo && image.width>512)ImageResize(&image,512,(int)(image.height*(512.0/image.width)));
            unsigned char *pixels=image.data;
            if(round||logo)for(int row=0;row<image.height;row++)for(int col=0;col<image.width;col++){unsigned char *pixel=pixels+((size_t)row*image.width+col)*4;if(logo&&pixel[0]>128&&pixel[1]>128&&pixel[2]>128){pixel[0]=255;pixel[1]=209;pixel[2]=0;}if(round==1){float dx=((float)col+.5f)/image.width*2-1,dy=((float)row+.5f)/image.height*2-1;float edge=(1-sqrtf(dx*dx+dy*dy))*fminf(image.width,image.height)/2;pixel[3]=(unsigned char)(pixel[3]*fminf(1,fmaxf(0,edge)));}}
            p->texture=LoadTextureFromImage(image);UnloadImage(image);if(p->texture.id)SetTextureFilter(p->texture,TEXTURE_FILTER_BILINEAR);
        }
    }
    Picture *p=&pictures[index];p->used=++picture_tick;if(p->texture.id){Rectangle source={0,0,(float)p->texture.width,(float)p->texture.height},dest={x,y,w,h};float scale=cover?fmaxf(w/source.width,h/source.height):fminf(w/source.width,h/source.height);if(cover){source.width=w/scale;source.height=h/scale;source.x=(p->texture.width-source.width)/2;source.y=(p->texture.height-source.height)/2;}else{dest.width=source.width*scale;dest.height=source.height*scale;dest.x+=(w-dest.width)/2;dest.y+=(h-dest.height)/2;}DrawTexturePro(p->texture,source,dest,(Vector2){0,0},0,color(tint));}
}
void ep_image(const char *path,float x,float y,float w,float h,unsigned int tint) { ep_picture(path,x,y,w,h,tint,0); }
void ep_circle(float x,float y,float radius,unsigned int tint) { DrawCircleV((Vector2){x,y},radius,color(tint)); }
void ep_icon(int kind,float x,float y,float size,unsigned int tint) {
    int row=-1;switch(kind){case 0:row=0;break;case 1:row=5;break;case 2:row=6;break;case 3:row=3;break;case 4:row=9;break;case 5:row=10;break;case 6:row=8;break;case 10:row=4;break;case 15:row=14;break;case 16:row=11;break;case 17:row=9;break;case 18:row=3;break;}
    if(row>=0&&navigation.id){float scale=navigation.width/56.f;DrawTexturePro(navigation,(Rectangle){0,row*28*scale,28*scale,28*scale},(Rectangle){x,y,size,size},(Vector2){0,0},0,color(tint));return;}
    if(kind==19&&currency.id){DrawTexturePro(currency,(Rectangle){0,0,(float)currency.width,(float)currency.height},(Rectangle){x,y,size,size},(Vector2){0,0},0,color(tint));return;}
    Color c=color(tint);float s=size/24;
    if(kind==0){for(int i=0;i<3;i++)DrawLineEx((Vector2){x+3*s,y+(6+i*6)*s},(Vector2){x+21*s,y+(6+i*6)*s},1.6f*s,c);}
    else if(kind==1){DrawLineEx((Vector2){x+3*s,y+12*s},(Vector2){x+12*s,y+3*s},2*s,c);DrawLineEx((Vector2){x+12*s,y+3*s},(Vector2){x+21*s,y+12*s},2*s,c);DrawRectangleLinesEx((Rectangle){x+6*s,y+11*s,12*s,11*s},1.5f*s,c);}
    else if(kind==2){DrawCircleLines((int)(x+12*s),(int)(y+7*s),4*s,c);DrawRectangleRoundedLinesEx((Rectangle){x+5*s,y+14*s,14*s,9*s},.6f,8,1.5f*s,c);}
    else if(kind==3){DrawCircleLines((int)(x+12*s),(int)(y+12*s),7*s,c);DrawCircleLines((int)(x+12*s),(int)(y+12*s),2.5f*s,c);for(int i=0;i<8;i++){float a=(float)i*PI/4;DrawLineEx((Vector2){x+(12+8*cosf(a))*s,y+(12+8*sinf(a))*s},(Vector2){x+(12+11*cosf(a))*s,y+(12+11*sinf(a))*s},2*s,c);}}
    else if(kind==4){DrawRectangleLinesEx((Rectangle){x+8*s,y+7*s,8*s,10*s},1.3f*s,c);DrawCircleLines((int)(x+12*s),(int)(y+3*s),3*s,c);DrawLineEx((Vector2){x+8*s,y+8*s},(Vector2){x+4*s,y+15*s},2*s,c);DrawLineEx((Vector2){x+16*s,y+8*s},(Vector2){x+20*s,y+15*s},2*s,c);DrawLineEx((Vector2){x+10*s,y+17*s},(Vector2){x+9*s,y+24*s},2*s,c);DrawLineEx((Vector2){x+14*s,y+17*s},(Vector2){x+15*s,y+24*s},2*s,c);}
    else if(kind==5){DrawRectangleLinesEx((Rectangle){x+4*s,y+7*s,16*s,15*s},1.5f*s,c);DrawRectangleLinesEx((Rectangle){x+8*s,y+2*s,8*s,6*s},1.5f*s,c);}
    else if(kind==6){ep_icon(2,x,y,size*.8f,tint);ep_icon(2,x+9*s,y+5*s,size*.7f,tint);}
    else if(kind==7){DrawRectangleLinesEx((Rectangle){x+3*s,y+4*s,18*s,14*s},1.5f*s,c);DrawTriangleLines((Vector2){x+6*s,y+18*s},(Vector2){x+6*s,y+23*s},(Vector2){x+12*s,y+18*s},c);}
    else if(kind==8){DrawCircleV((Vector2){x+12*s,y+12*s},5*s,c);for(int i=0;i<8;i++){float a=(float)i*PI/4;DrawLineEx((Vector2){x+(12+8*cosf(a))*s,y+(12+8*sinf(a))*s},(Vector2){x+(12+11*cosf(a))*s,y+(12+11*sinf(a))*s},1.4f*s,c);}}
    else if(kind==9){DrawCircleV((Vector2){x+12*s,y+12*s},9*s,c);Color cut=ui_mode&&y<56?(dark?(Color){32,35,41,255}:(Color){0,116,189,255}):background();DrawCircleV((Vector2){x+16*s,y+8*s},8*s,cut);}
    else if(kind==10){DrawCircleLines((int)(x+10*s),(int)(y+10*s),6*s,c);DrawLineEx((Vector2){x+15*s,y+15*s},(Vector2){x+22*s,y+22*s},2*s,c);}
    else if(kind==11){DrawRectangleRounded((Rectangle){x+2*s,y+6*s,20*s,12*s},.6f,8,c);DrawLineEx((Vector2){x+6*s,y+12*s},(Vector2){x+12*s,y+12*s},2*s,background());DrawLineEx((Vector2){x+9*s,y+9*s},(Vector2){x+9*s,y+15*s},2*s,background());DrawCircleV((Vector2){x+17*s,y+12*s},1.4f*s,background());}
    else if(kind==12){DrawLineEx((Vector2){x+16*s,y+5*s},(Vector2){x+8*s,y+12*s},2*s,c);DrawLineEx((Vector2){x+8*s,y+12*s},(Vector2){x+16*s,y+19*s},2*s,c);}
    else if(kind==13){for(int i=0;i<3;i++)DrawCircleV((Vector2){x+(5+i*7)*s,y+12*s},1.7f*s,c);}
}
