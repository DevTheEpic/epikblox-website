#define GL_GLEXT_PROTOTYPES
#include <GL/gl.h>
#include <GL/glext.h>
#include "raylib.h"
#include "paired_gl.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum Fault { HEALTHY, UNWRITTEN, READ_ERROR, BLACK_BYTES, NO_MARKER };
static enum Fault fault;
static int full_reads, default_reads, offscreen_reads, default_only;
static const int width = 640, height = 480;
extern void *rlGetProcAddress(const char *name);

static void read_intercept(GLint x, GLint y, GLsizei w, GLsizei h, GLenum format, GLenum type,
                           void *dst) {
    if (w == width && h == height) {
        full_reads++;
        GLint fbo=-1;glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING,&fbo);
        if (fbo==0) default_reads++; else offscreen_reads++;
        if (default_only && fbo!=0) {
            glReadPixels(x, y, w, h, format, type, dst);
            return;
        }
        if (fault == UNWRITTEN) return;
        if (fault == READ_ERROR) {
            glReadPixels(x, y, w, h, 0xdead, type, dst);
            return;
        }
        if (fault == BLACK_BYTES) {
            assert(format == GL_RGBA && type == GL_UNSIGNED_BYTE);
            memset(dst, 0, (size_t)w * (size_t)h * 4);
            return;
        }
    }
    glReadPixels(x, y, w, h, format, type, dst);
}
static void clear_intercept(GLenum buffer, GLint target, const GLfloat *v) {
    if (fault == NO_MARKER) {
        GLint fbo = -1;
        glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &fbo);
        if (fbo == 0) return;
    }
    glClearBufferfv(buffer, target, v);
}
// Substitute only in the diagnostic under test. OpenGL verification always uses
// the real GL library and the ordinary window's active context.
void *test_pair_proc(const char *name) {
    if (strcmp(name, "glReadPixels") == 0) return (void *)read_intercept;
    if (strcmp(name, "glClearBufferfv") == 0) return (void *)clear_intercept;
    return rlGetProcAddress(name);
}
// The integrated engine reports and drains these phase-specific errors.
// This fixture substitutes its recorder, leaving actual GL state and GL errors real.
unsigned int ep_gl_check_asset(const char *phase, uint64_t token) {
    (void)phase; (void)token;
    GLenum first=glGetError(), e=first;
    for (int i=0; i<8 && e!=GL_NO_ERROR; ++i) e=glGetError();
    return first;
}
void force_fault(int kind, int only_default) { fault=(enum Fault)kind; default_only=only_default; }
#ifndef INTERCEPT_ONLY
static void resolved_world(void) {
    GLint max_samples=0;
    glGetIntegerv(GL_MAX_SAMPLES,&max_samples);
    assert(max_samples>=2);
    GLuint fbo=0,color=0;
    glGenFramebuffers(1,&fbo);
    glBindFramebuffer(GL_FRAMEBUFFER,fbo);
    glGenRenderbuffers(1,&color);
    glBindRenderbuffer(GL_RENDERBUFFER,color);
    GLint samples=max_samples>=4 ? 4 : 2;
    glRenderbufferStorageMultisample(GL_RENDERBUFFER,samples,GL_RGBA8,width,height);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_RENDERBUFFER,color);
    glReadBuffer(GL_COLOR_ATTACHMENT0);
    glDrawBuffer(GL_COLOR_ATTACHMENT0);
    assert(glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE);
    glClearColor(.125f,.75f,.5f,1.f);
    glClear(GL_COLOR_BUFFER_BIT);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER,0);glDrawBuffer(GL_BACK);
    glBlitFramebuffer(0,0,width,height,0,0,width,height,GL_COLOR_BUFFER_BIT,GL_NEAREST);
    glBindFramebuffer(GL_FRAMEBUFFER,0);glReadBuffer(GL_BACK);
    glDeleteRenderbuffers(1,&color);glDeleteFramebuffers(1,&fbo);
    assert(glGetError()==GL_NO_ERROR);
    printf("explicit scene MSAA samples=%d, resolved into ordinary back buffer\n",samples);
}
int main(void) {
    const uint32_t token = 0x175afc39;
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(width, height, "Render evidence regression");
    assert(IsWindowReady());
    ep_pair_gl_init();
    GLint samples=0; glGetIntegerv(GL_SAMPLES, &samples);
    printf("platform=%s samples=%d\n", ep_pair_driver(1), samples);
    const char *labels[] = {"normal", "untouched", "GL_INVALID_ENUM", "driver-returned-black", "stamp-not-written"};
    for (int pass=0; pass<=1; pass++) {
      default_only=pass;
      for (int mode = HEALTHY; mode <= NO_MARKER; mode++) {
        if (default_only && (mode==HEALTHY || mode==NO_MARKER)) continue;
        fault = (enum Fault)mode;
        glReadBuffer(GL_BACK);
        glDrawBuffer(GL_BACK);
        glDisable(GL_SCISSOR_TEST);
        if (mode==HEALTHY) resolved_world();
        else { glClearColor(.125f, .75f, .5f, 1); glClear(GL_COLOR_BUFFER_BIT); }
        // The Intel report named the physical selector at the time of capture.
        // Verify that spelling in addition to GL_BACK tested by the mixed fixture.
        glDrawBuffer(GL_BACK_LEFT);
        assert(glGetError() == GL_NO_ERROR);
        full_reads = default_reads = offscreen_reads = 0;
        EpPairGL result;
        int status = ep_pair_stamp(token, 1, &result);
        const GLenum error = glGetError();
        assert(default_reads == 1 && full_reads == default_reads + offscreen_reads);
        unsigned char center[4], white[4];
        glReadPixels(320, 240, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, center);
        glReadPixels(19, height - 20, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, white);
        assert(glGetError() == GL_NO_ERROR);
        assert(center[1] >= 190 && center[1] <= 192);
        if (fault == NO_MARKER) assert(!memcmp(white, center, 4));
        else assert(white[0] == 255 && white[1] == 255 && white[2] == 255);
        int returned = result.rgba != NULL && result.byte_count == (uint32_t)width * height * 4;
        int all_zero = 0;
        if (returned) {
            all_zero = 1;
            for (uint32_t i = 0; i < result.byte_count; i++) {
                if (result.rgba[i] != 0) { all_zero = 0; break; }
            }
        }
        printf("%s(%s): status=%d marker=%d has_image=%d all_bytes_zero=%d GLerror=%x default/full_fbo=%d/%d real_world_green=%u real_marker_red=%u\n",
               labels[mode], default_only?"default only":"all full reads", status, result.marker_matched,
               returned, all_zero, error, default_reads, offscreen_reads, center[1], white[0]);
#ifdef BASELINE
        assert(status == 2 && returned && result.readback);
        assert(offscreen_reads==0 && result.marker_matched == (fault == HEALTHY));
        assert(error == (fault == READ_ERROR ? GL_INVALID_ENUM : GL_NO_ERROR));
        assert(all_zero == (fault == UNWRITTEN || fault == READ_ERROR || fault == BLACK_BYTES));
#else
        const int expected[] = {2,-8,-6,-7,-7};
        assert(result.selected_read == GL_BACK_LEFT && result.selected_draw == GL_BACK_LEFT);
        GLint draw_selector = 0, read_selector = 0;
        glGetIntegerv(GL_DRAW_BUFFER, &draw_selector);
        glGetIntegerv(GL_READ_BUFFER, &read_selector);
        assert(draw_selector == GL_BACK_LEFT && read_selector == GL_BACK);
        assert(status==(default_only ? 3 : expected[mode]));
        assert(error==GL_NO_ERROR);
        assert(result.direct_status==expected[mode]);
        if (fault==HEALTHY || default_only) {
            assert(returned && result.readback && result.marker_matched && !all_zero);
            size_t c=4*((size_t)width*240+320);
            assert(result.rgba[c+1]>=190 && result.rgba[c+1]<=192);
        } else {
            assert(!returned && result.rgba==NULL && result.byte_count==0);
            assert(!result.marker_matched);
        }
        if (fault!=HEALTHY) {
            assert(result.control_status==1 && offscreen_reads==1);
            if (fault==READ_ERROR) assert(result.error_read==GL_INVALID_ENUM);
        }
#endif
      }
    }
    ep_pair_gl_close(); CloseWindow();
    return 0;
}

#endif
