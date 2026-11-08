#ifndef EPIK_PLATFORM_H
#define EPIK_PLATFORM_H
#include <stdint.h>
#include "render_probe.h"
void ep_ui_init(const void *font);
void ep_ui_assets(const char *assets);
typedef struct { float dt, mouse_x, mouse_y, dx, dy, wheel; int width,height,focused,close; uint32_t keys,pressed; int left,right; } EpFrame;
void ep_ui_start(EpFrame *frame);
int ep_ui_hover(float x, float y, float w, float h);
void ep_ui_finish(void);
float ep_ui_pixel_scale(void);
void ep_ui_close(void);
void ep_ui_begin(void);
void ep_ui_finish_pointer(void);
void ep_audio_init(const char *assets);
void ep_audio_close(void);
void ep_audio_stop(void);
void ep_avatar_init(const char *assets);
void ep_avatar_upload_frame(void);
void ep_avatar_abandon_context(void);
void ep_avatar_close(void);
int ep_init(const char *assets, int width, int height, int hidden, int studio);
void ep_close(void);
void ep_poll(EpFrame *frame);
void ep_mouse_mode(int mode);
int ep_cursor_test(void);
void ep_begin(uint32_t color);
void ep_end(void);
void ep_world(const float *eye,const float *target);
void ep_world_end(void);
void ep_preview_light(const float *eye);
int ep_mesh(const float *vertices,int count);
int ep_ept(const char *path);
void ep_instances(int mesh,const float *matrices,int count,uint32_t color);
void ep_sphere(const float *position,float radius,uint32_t color);
void ep_text(float x,float y,float size,const char *text,uint32_t color);
void ep_rect(float x,float y,float w,float h,uint32_t color);
int ep_button(int id,float x,float y,float w,float h,const char *text,int enabled);
int ep_textbox(int id,float x,float y,float w,float h,char *text,int capacity,int secret);
void ep_focus(int id);
int ep_fullscreen(void);
void ep_capture(const char *path);
void ep_open(const char *url);
int ep_secret_save(const char *path,const unsigned char *data,int size);
int ep_secret_load(const char *path,unsigned char *data,int capacity);
#ifdef _WIN32
void ep_win_prepare(int studio);
void ep_win_init(void *window);
void ep_win_close(void);
void ep_win_poll(float *dx,float *dy,int focused,int right);
void ep_win_mouse(int mode);
#endif
#endif
