// All GL work in this module is confined to the thread that owns the window.
// The watchdog reads atomic state only; it never calls a graphics driver.
#include "render_probe.h"
#include "ep_diagnostics.h"
#include "raylib.h"
#include <stdint.h>
#include <string.h>

typedef struct GLFWwindow GLFWwindow;
extern GLFWwindow *glfwGetCurrentContext(void);
extern void glfwMakeContextCurrent(GLFWwindow *window);
extern void *rlGetProcAddress(const char *proc);
extern void rlDrawRenderBatchActive(void);

#ifdef _WIN32
#define EP_GL_CALL __stdcall
#else
#define EP_GL_CALL
#endif
typedef const unsigned char *(EP_GL_CALL *GetStringProc)(unsigned int name);
typedef unsigned int (EP_GL_CALL *GetErrorProc)(void);
typedef void *(EP_GL_CALL *FenceProc)(unsigned int condition,unsigned int flags);
typedef unsigned int (EP_GL_CALL *WaitProc)(void *fence,unsigned int flags,uint64_t timeout);
typedef void (EP_GL_CALL *DeleteSyncProc)(void *fence);

enum {
    EP_GL_VENDOR=0x1f00, EP_GL_RENDERER=0x1f01, EP_GL_VERSION=0x1f02,
    EP_GPU_COMPLETE=0x9117, EP_ALREADY_SIGNALED=0x911a,
    EP_TIMEOUT_EXPIRED=0x911b, EP_CONDITION_SATISFIED=0x911c,
    EP_CONTEXT_LOST=0x0507
};

static struct {
    GLFWwindow *owner;
    GetErrorProc get_error;
    FenceProc insert_fence;
    WaitProc poll_fence;
    DeleteSyncProc delete_fence;
    void *fence;
    double last_probe, submitted_at, last_wait_report;
    uint64_t frame, submitted_frame;
    int context_lost;
    int screen_w,screen_h,drawable_w,drawable_h,scale_x,scale_y;
    double last_surface;
} probe;

void ep_render_probe_init(void) {
    memset(&probe,0,sizeof(probe));
    probe.owner=glfwGetCurrentContext();
#ifdef _WIN32
    ep_win_store_render_context();
#endif
    probe.get_error=(GetErrorProc)rlGetProcAddress("glGetError");
    if (!ep_diag_enabled()) return;
    GetStringProc get_string=(GetStringProc)rlGetProcAddress("glGetString");
    if (get_string) ep_diag_gpu((const char *)get_string(EP_GL_VENDOR),
                                (const char *)get_string(EP_GL_RENDERER),
                                (const char *)get_string(EP_GL_VERSION));
    probe.insert_fence=(FenceProc)rlGetProcAddress("glFenceSync");
    probe.poll_fence=(WaitProc)rlGetProcAddress("glClientWaitSync");
    probe.delete_fence=(DeleteSyncProc)rlGetProcAddress("glDeleteSync");
    ep_diag_event("gpu_fence_supported",0,probe.insert_fence && probe.poll_fence && probe.delete_fence);
}

// CEF and native platform calls run on the window thread as well. glfw's
// thread-local binding may still look correct if another WGL user bound a
// different drawable directly. Restore the original context, not a fresh one,
// so already uploaded EpikBlox resources retain their ownership.
int ep_render_ready(void) {
    if (!probe.owner || probe.context_lost) return 0;
    int matches=glfwGetCurrentContext()==probe.owner;
#ifdef _WIN32
    matches=matches && ep_win_render_context_matches();
#endif
    if (matches) return 1;
    ep_diag_stage(EP_DIAG_CONTEXT);
    ep_diag_event("context_binding_changed",probe.frame,0);
    glfwMakeContextCurrent(probe.owner);
    matches=glfwGetCurrentContext()==probe.owner;
#ifdef _WIN32
    matches=matches && ep_win_render_context_matches();
#endif
    ep_diag_event("context_rebind_result",probe.frame,matches);
    return matches;
}

unsigned int ep_gl_check_asset(const char *tag,uint64_t asset_key) {
    unsigned int first=0;
    if (!probe.get_error) return 0;
    // A lost context or defective driver must not spin the render thread.
    for (int i=0;i<8;i++) {
        unsigned int error=probe.get_error();
        if (!error) break;
        if (!first) first=error;
        ep_diag_event(tag,asset_key,error);
        if (error==EP_CONTEXT_LOST) { probe.context_lost=1; break; }
    }
    return first;
}

static void sample_surface(void) {
    double now=GetTime();
    if (probe.frame>1 && !IsWindowResized() && now-probe.last_surface<1.) return;
    probe.last_surface=now;
    int width=GetScreenWidth(),height=GetScreenHeight();
    int drawable_w=GetRenderWidth(),drawable_h=GetRenderHeight();
    Vector2 scale=GetWindowScaleDPI();
    int scale_x=(int)(scale.x*1000+.5f),scale_y=(int)(scale.y*1000+.5f);
    if (width==probe.screen_w && height==probe.screen_h && drawable_w==probe.drawable_w &&
        drawable_h==probe.drawable_h && scale_x==probe.scale_x && scale_y==probe.scale_y) return;
    probe.screen_w=width; probe.screen_h=height;
    probe.drawable_w=drawable_w; probe.drawable_h=drawable_h;
    probe.scale_x=scale_x; probe.scale_y=scale_y;
    ep_diag_event("screen_width",probe.frame,width);
    ep_diag_event("screen_height",probe.frame,height);
    ep_diag_event("drawable_width",probe.frame,drawable_w);
    ep_diag_event("drawable_height",probe.frame,drawable_h);
    ep_diag_event("dpi_x_milli",probe.frame,scale_x);
    ep_diag_event("dpi_y_milli",probe.frame,scale_y);
}

void ep_render_probe_begin(void) {
    probe.frame++;
    ep_diag_stage(EP_DIAG_DRAW);
    if (ep_diag_enabled()) sample_surface();
}

void ep_render_probe_flush(void) {
    if (ep_diag_enabled()) {
        // Raylib usually flushes in EndDrawing. Split that call from the
        // swap/pacing/event-pump stage so a hang points to a useful boundary.
        rlDrawRenderBatchActive();
        double now=GetTime();
        if (probe.frame<=8 || now-probe.last_probe>=1.) {
            ep_gl_check_asset("frame_gl_error",probe.frame);
            if (probe.fence) {
                unsigned int result=probe.poll_fence(probe.fence,0,0);
                if (result==EP_ALREADY_SIGNALED || result==EP_CONDITION_SATISFIED) {
                    ep_diag_event("gpu_frame_complete",probe.submitted_frame,(int64_t)((now-probe.submitted_at)*1000.));
                } else if (result==EP_TIMEOUT_EXPIRED) {
                    if (now-probe.last_wait_report>=2.) {
                        ep_diag_event("gpu_frame_pending",probe.submitted_frame,(int64_t)((now-probe.submitted_at)*1000.));
                        probe.last_wait_report=now;
                    }
                } else {
                    ep_diag_event("gpu_fence_poll_failed",probe.submitted_frame,result);
                }
                if (result!=EP_TIMEOUT_EXPIRED) {
                    probe.delete_fence(probe.fence);
                    probe.fence=NULL;
                }
            }
            if (!probe.fence && probe.insert_fence && probe.poll_fence && probe.delete_fence && !probe.context_lost) {
                probe.fence=probe.insert_fence(EP_GPU_COMPLETE,0);
                if (probe.fence) {
                    probe.submitted_frame=probe.frame;
                    probe.submitted_at=now;
                }
            }
            probe.last_probe=now;
        }
    }
    ep_diag_stage(EP_DIAG_PRESENT);
}

void ep_render_probe_presented(void) {
    // EndDrawing returned. A completed GL fence separately confirms the GPU
    // processed a submitted frame. Neither measures the physical panel.
    ep_diag_stage(EP_DIAG_PRESENTED);
}

void ep_render_probe_close(void) {
    if (probe.fence && ep_render_ready()) probe.delete_fence(probe.fence);
    memset(&probe,0,sizeof(probe));
}
