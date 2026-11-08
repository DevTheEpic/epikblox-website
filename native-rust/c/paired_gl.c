// Render-thread-only probe. Keep the original engine context and its GL state.
// The caller flushes engine draws before this stamp, then performs the usual swap.
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#include "paired_gl.h"
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#define GLCALL APIENTRY
#else
#include <time.h>
#define GLCALL
#endif

typedef struct GLFWwindow GLFWwindow;
extern GLFWwindow *glfwGetCurrentContext(void);
extern void glfwGetWindowSize(GLFWwindow *, int *, int *);
extern void glfwGetFramebufferSize(GLFWwindow *, int *, int *);
extern void glfwGetWindowContentScale(GLFWwindow *, float *, float *);
extern int glfwExtensionSupported(const char *);
extern void *GetWindowHandle(void);
extern void *rlGetProcAddress(const char *);
#ifdef __linux__
extern int glfwGetPlatform(void);
#endif

enum {
    BACK = 0x0405, COLOR = 0x1800, RGBA = 0x1908, UNSIGNED_BYTE = 0x1401,
    VIEWPORT = 0x0ba2, SCISSOR_BOX = 0x0c10, SCISSOR_TEST = 0x0c11,
    COLOR_WRITEMASK = 0x0c23, DOUBLEBUFFER = 0x0c32, DRAW_BUFFER0 = 0x8825,
    MAX_DRAW_BUFFERS = 0x8824, READ_BUFFER = 0x0c02, RASTERIZER_DISCARD = 0x8c89,
    DRAW_FBO = 0x8ca9, READ_FBO = 0x8ca8, DRAW_BINDING = 0x8ca6, READ_BINDING = 0x8caa,
    PACK_PBO = 0x88eb, PACK_BINDING = 0x88ed, PACK_SWAP_BYTES = 0x0d00,
    PACK_LSB_FIRST = 0x0d01, PACK_ROW_LENGTH = 0x0d02, PACK_SKIP_ROWS = 0x0d03,
    PACK_SKIP_PIXELS = 0x0d04, PACK_ALIGNMENT = 0x0d05,
    PACK_SKIP_IMAGES = 0x806b, PACK_IMAGE_HEIGHT = 0x806c, PACK_INVERT_MESA = 0x8758,
    MAJOR_VERSION = 0x821b, MINOR_VERSION = 0x821c,
    CELL = 6, COLUMNS = 36, LEFT_MARGIN = 16, TOP_MARGIN = 16,
    MAX_READ_BYTES = 64 * 1024 * 1024
};
typedef unsigned int Enum;
typedef unsigned char Bool;
#define GL_PROC(name, result, args) typedef result (GLCALL *name##Proc) args
GL_PROC(GetString, const unsigned char *, (Enum));
GL_PROC(GetInteger, void, (Enum, int *));
GL_PROC(GetBoolean, void, (Enum, Bool *));
GL_PROC(GetBooleanIndex, void, (Enum, unsigned, Bool *));
GL_PROC(IsEnabled, Bool, (Enum));
GL_PROC(Toggle, void, (Enum));
GL_PROC(ToggleIndex, void, (Enum, unsigned));
GL_PROC(Scissor, void, (int, int, int, int));
GL_PROC(ScissorIndex, void, (unsigned, int, int, int, int));
GL_PROC(ColorMask, void, (unsigned, Bool, Bool, Bool, Bool));
GL_PROC(ClearColorBuffer, void, (Enum, int, const float *));
GL_PROC(Bind, void, (Enum, unsigned));
GL_PROC(Buffer, void, (Enum));
GL_PROC(DrawBuffers, void, (int, const Enum *));
GL_PROC(PixelStore, void, (Enum, int));
GL_PROC(ReadPixels, void, (int, int, int, int, Enum, Enum, void *));

static struct {
    GLFWwindow *window;
    GetIntegerProc get;
    GetBooleanProc boolean;
    GetBooleanIndexProc boolean_index;
    IsEnabledProc enabled;
    ToggleProc enable, disable;
    ToggleIndexProc enable_i, disable_i;
    ScissorProc scissor;
    ScissorIndexProc scissor_i;
    ColorMaskProc mask;
    ClearColorBufferProc clear;
    BindProc fbo, buffer;
    BufferProc read_buffer, draw_buffer;
    DrawBuffersProc draws;
    PixelStoreProc pack;
    ReadPixelsProc read;
    int valid, invert, indexed_scissors, draw_count;
    Enum *draw_slots;
    char driver[3][241];
    unsigned char *pixels;
    size_t capacity;
#ifdef _WIN32
    HWND hwnd;
    HDC dc;
    HGLRC rc;
    HDC (WINAPI *get_dc)(void);
    HGLRC (WINAPI *get_rc)(void);
    HANDLE (WINAPI *set_thread_dpi)(HANDLE);
#endif
} gl;

static uint64_t count_time(void) {
#ifdef _WIN32
    LARGE_INTEGER time;
    return QueryPerformanceCounter(&time) ? (uint64_t)time.QuadPart : 0;
#else
    struct timespec time;
    if (clock_gettime(CLOCK_MONOTONIC, &time) != 0) return 0;
    return (uint64_t)time.tv_sec * 1000000000ull + (uint64_t)time.tv_nsec;
#endif
}

static uint64_t frequency(void) {
#ifdef _WIN32
    LARGE_INTEGER frequency;
    return QueryPerformanceFrequency(&frequency) ? (uint64_t)frequency.QuadPart : 0;
#else
    return 1000000000ull;
#endif
}

void ep_pair_gl_close(void) {
    free(gl.draw_slots);
    free(gl.pixels);
    memset(&gl, 0, sizeof(gl));
}

#define LOAD(member, type, name) gl.member = (type##Proc)rlGetProcAddress(name)

const char *ep_pair_driver(int field) {
    return field >= 0 && field < 3 ? gl.driver[field] : "";
}

void ep_pair_gl_init(void) {
    ep_pair_gl_close();
    gl.window = glfwGetCurrentContext();
    if (!gl.window) return;
#ifdef _WIN32
    gl.hwnd = (HWND)GetWindowHandle();
    HMODULE driver = GetModuleHandleW(L"opengl32.dll");
    HMODULE user = GetModuleHandleW(L"user32.dll");
    if (driver) {
        gl.get_dc = (HDC (WINAPI *)(void))GetProcAddress(driver, "wglGetCurrentDC");
        gl.get_rc = (HGLRC (WINAPI *)(void))GetProcAddress(driver, "wglGetCurrentContext");
    }
    if (user) gl.set_thread_dpi = (HANDLE (WINAPI *)(HANDLE))GetProcAddress(user, "SetThreadDpiAwarenessContext");
    gl.dc = gl.get_dc ? gl.get_dc() : NULL;
    gl.rc = gl.get_rc ? gl.get_rc() : NULL;
#endif
    GetStringProc string = (GetStringProc)rlGetProcAddress("glGetString");
    for (int i = 0; string && i < 3; ++i) {
        const unsigned char *label = string(0x1f00u + i); // VENDOR, RENDERER, VERSION
        for (size_t k = 0; label && k + 1 < sizeof(gl.driver[i]) && label[k]; ++k) {
            gl.driver[i][k] = label[k] >= 32 && label[k] < 127 ? (char)label[k] : '?';
        }
    }
    LOAD(get, GetInteger, "glGetIntegerv");
    LOAD(boolean, GetBoolean, "glGetBooleanv");
    LOAD(boolean_index, GetBooleanIndex, "glGetBooleani_v");
    LOAD(enabled, IsEnabled, "glIsEnabled");
    LOAD(enable, Toggle, "glEnable");
    LOAD(disable, Toggle, "glDisable");
    LOAD(scissor, Scissor, "glScissor");
    LOAD(mask, ColorMask, "glColorMaski");
    LOAD(clear, ClearColorBuffer, "glClearBufferfv");
    LOAD(fbo, Bind, "glBindFramebuffer");
    LOAD(buffer, Bind, "glBindBuffer");
    LOAD(read_buffer, Buffer, "glReadBuffer");
    LOAD(draw_buffer, Buffer, "glDrawBuffer");
    LOAD(draws, DrawBuffers, "glDrawBuffers");
    LOAD(pack, PixelStore, "glPixelStorei");
    LOAD(read, ReadPixels, "glReadPixels");
    if (!(gl.get && gl.boolean && gl.boolean_index && gl.enabled && gl.enable && gl.disable &&
          gl.scissor && gl.mask && gl.clear && gl.fbo && gl.buffer && gl.read_buffer &&
          gl.draw_buffer && gl.draws && gl.pack && gl.read)) return;
    int major = 0, minor = 0;
    gl.get(MAJOR_VERSION, &major);
    gl.get(MINOR_VERSION, &minor);
    gl.indexed_scissors = major > 4 || (major == 4 && minor >= 1) ||
                          glfwExtensionSupported("GL_ARB_viewport_array");
    if (gl.indexed_scissors) {
        LOAD(enable_i, ToggleIndex, "glEnablei");
        LOAD(disable_i, ToggleIndex, "glDisablei");
        LOAD(scissor_i, ScissorIndex, "glScissorIndexed");
        if (!gl.enable_i || !gl.disable_i || !gl.scissor_i) return;
    }
    gl.invert = glfwExtensionSupported("GL_MESA_pack_invert");
    gl.get(MAX_DRAW_BUFFERS, &gl.draw_count);
    if (gl.draw_count < 1 || gl.draw_count > 256) return;
    gl.draw_slots = calloc((size_t)gl.draw_count, sizeof(*gl.draw_slots));
    gl.valid = gl.draw_slots != NULL;
}

static uint64_t handle(const void *value) { return (uint64_t)(uintptr_t)value; }

static int environment(EpPairGL *o) {
    o->qpc = count_time();
    o->frequency = frequency();
    o->expected_glfw = handle(gl.window);
    o->current_glfw = handle(glfwGetCurrentContext());
    if (!gl.window) return 0;
    glfwGetFramebufferSize(gl.window, &o->fb_w, &o->fb_h);
    glfwGetWindowSize(gl.window, &o->window_w, &o->window_h);
    float sx = 0, sy = 0;
    glfwGetWindowContentScale(gl.window, &sx, &sy);
    o->dpi_x = (int)(sx * 96.0f + 0.5f);
    o->dpi_y = (int)(sy * 96.0f + 0.5f);
#ifdef _WIN32
    HDC current_dc = gl.get_dc ? gl.get_dc() : NULL;
    HGLRC current_rc = gl.get_rc ? gl.get_rc() : NULL;
    HWND dc_hwnd = current_dc ? WindowFromDC(current_dc) : NULL;
    o->hwnd = handle(gl.hwnd);
    o->expected_dc = handle(gl.dc);
    o->current_dc = handle(current_dc);
    o->expected_rc = handle(gl.rc);
    o->current_rc = handle(current_rc);
    o->dc_hwnd = handle(dc_hwnd);
    if (current_dc) {
        o->pixel_format = GetPixelFormat(current_dc);
        PIXELFORMATDESCRIPTOR format = {0};
        if (o->pixel_format > 0 && DescribePixelFormat(current_dc, o->pixel_format, sizeof(format), &format))
            o->pixel_format_flags = format.dwFlags;
    }
    RECT client;
    HANDLE previous = gl.set_thread_dpi ? gl.set_thread_dpi((HANDLE)(intptr_t)-4) : NULL;
    if (GetClientRect(gl.hwnd, &client)) {
        o->client_w = client.right - client.left;
        o->client_h = client.bottom - client.top;
    }
    if (previous) gl.set_thread_dpi(previous);
    if (!gl.hwnd || !gl.rc || !gl.dc || gl.rc != current_rc || gl.dc != current_dc ||
        dc_hwnd != gl.hwnd) return 0;
#else
    o->client_w = o->fb_w;
    o->client_h = o->fb_h;
#ifdef __linux__
    // On the X11 backend raylib returns a pointer to its XID variable.
    if (glfwGetPlatform() == 0x00060004) {
        unsigned long *native = GetWindowHandle();
        if (native) o->hwnd = *native;
    }
#endif
#endif
    return o->expected_glfw == o->current_glfw;
}

static void scissor(int x, int y, int w, int h) {
    if (gl.indexed_scissors) gl.scissor_i(0, x, y, w, h);
    else gl.scissor(x, y, w, h);
}

static void set_scissor(int on) {
    if (gl.indexed_scissors) {
        if (on) gl.enable_i(SCISSOR_TEST, 0);
        else gl.disable_i(SCISSOR_TEST, 0);
    } else if (on) gl.enable(SCISSOR_TEST);
    else gl.disable(SCISSOR_TEST);
}

static int bit_at(uint32_t token, int col) {
    return col < 4 ? col != 1 : (int)((token >> (col - 4)) & 1u);
}

static void write_marker(uint32_t token, int height) {
    static const float black[4] = {0,0,0,1}, white[4] = {1,1,1,1};
    scissor(LEFT_MARGIN, height - TOP_MARGIN - 2*CELL, CELL*COLUMNS, CELL*2);
    gl.clear(COLOR, 0, black); // The clear color parameter itself is untouched.
    for (int row = 0; row < 2; ++row) {
        for (int col = 0; col < COLUMNS;) {
            if ((bit_at(token, col) ^ row) == 0) { ++col; continue; }
            const int begin = col++;
            while (col < COLUMNS && (bit_at(token, col) ^ row)) ++col;
            scissor(LEFT_MARGIN + begin*CELL, height - TOP_MARGIN - (row+1)*CELL,
                    (col-begin)*CELL, CELL);
            gl.clear(COLOR, 0, white);
        }
    }
}

static int capture(uint32_t token, EpPairGL *o) {
    if (o->fb_w > MAX_READ_BYTES / 4 / o->fb_h) return -5;
    size_t size = (size_t)o->fb_w * (size_t)o->fb_h * 4;
    if (size > gl.capacity) {
        unsigned char *larger = realloc(gl.pixels, size);
        if (!larger) return -5;
        gl.pixels = larger;
        gl.capacity = size;
    }
    // Do not expose stale/uninitialized memory if a driver rejects a read.
    memset(gl.pixels, 0, size);
    static const Enum fields[] = {PACK_ALIGNMENT, PACK_ROW_LENGTH, PACK_SKIP_ROWS,
        PACK_SKIP_PIXELS, PACK_IMAGE_HEIGHT, PACK_SKIP_IMAGES, PACK_SWAP_BYTES, PACK_LSB_FIRST,
        PACK_INVERT_MESA};
    int saved[sizeof(fields)/sizeof(fields[0])];
    int count = (int)(sizeof(fields)/sizeof(fields[0])) - !gl.invert;
    gl.buffer(PACK_PBO, 0);
    for (int i = 0; i < count; ++i) {
        gl.get(fields[i], &saved[i]);
        gl.pack(fields[i], fields[i] == PACK_ALIGNMENT ? 1 : 0);
    }
    gl.read(0, 0, o->fb_w, o->fb_h, RGBA, UNSIGNED_BYTE, gl.pixels);
    for (int i = 0; i < count; ++i) gl.pack(fields[i], saved[i]);
    gl.buffer(PACK_PBO, (unsigned)o->pack_pbo);
    o->byte_count = (uint32_t)size;
    o->rgba = gl.pixels;
    o->readback = 1;
    o->marker_matched = 1;
    for (int row = 0; row < 2; ++row) {
        int y = o->fb_h - 1 - (TOP_MARGIN + CELL*row + CELL/2);
        for (int col = 0; col < COLUMNS; ++col) {
            int x = LEFT_MARGIN + CELL*col + CELL/2;
            const unsigned char *p = gl.pixels + ((size_t)y*o->fb_w + x)*4;
            int expected = (bit_at(token,col) ^ row) ? 255 : 0;
            if (p[0] != expected || p[1] != expected || p[2] != expected) o->marker_matched = 0;
        }
    }
    return 2;
}

int ep_pair_stamp(uint32_t token, int readback, EpPairGL *o) {
    if (!o) return -4;
    memset(o, 0, sizeof(*o));
    o->gl_doublebuffer = -1;
    int status = -4;
    Bool double_buffered = 0;
    if (!token) goto done;
    status = -1;
    if (!environment(o)) goto done;
    status = -2;
    if (!gl.valid) goto done;
    gl.get(VIEWPORT, o->viewport);
    gl.get(SCISSOR_BOX, o->scissor);
    o->scissor_on = gl.enabled(SCISSOR_TEST) != 0;
    gl.get(READ_BINDING, &o->read_fbo);
    gl.get(DRAW_BINDING, &o->draw_fbo);
    gl.get(READ_BUFFER, &o->read_buffer);
    gl.get(DRAW_BUFFER0, &o->draw_buffer);
    gl.get(PACK_BINDING, &o->pack_pbo);
    gl.get(PACK_ALIGNMENT, &o->pack_alignment);
    status = -3;
    if (o->fb_w < LEFT_MARGIN + COLUMNS*CELL || o->fb_h < TOP_MARGIN + 2*CELL) goto done;
    // Read/draw selections belong to the framebuffer. Leave the original FBO
    // objects' selections intact, and restore the default object's selections
    // before rebinding the original objects.
    gl.fbo(DRAW_FBO, 0);
    gl.fbo(READ_FBO, 0);
    gl.get(DRAW_BUFFER0, &o->default_draw_buffer);
    gl.get(READ_BUFFER, &o->default_read_buffer);
    gl.boolean(DOUBLEBUFFER, &double_buffered);
    o->gl_doublebuffer = double_buffered != 0;
    if (double_buffered) {
        int changed_draw = (o->default_draw_buffer != BACK);
        int slots_used = 1;
        if (changed_draw) {
            for (int i = 0; i < gl.draw_count; ++i) {
                int target = 0;
                gl.get(DRAW_BUFFER0 + i, &target);
                gl.draw_slots[i] = (Enum)target;
                if (target) slots_used = i + 1;
            }
            gl.draw_buffer(BACK);
        }
        Bool mask[4];
        gl.boolean_index(COLOR_WRITEMASK, 0, mask);
        gl.mask(0, 1, 1, 1, 1);
        int discard = gl.enabled(RASTERIZER_DISCARD);
        if (discard) gl.disable(RASTERIZER_DISCARD);
        if (!o->scissor_on) set_scissor(1);
        write_marker(token, o->fb_h);
        scissor(o->scissor[0], o->scissor[1], o->scissor[2], o->scissor[3]);
        if (!o->scissor_on) set_scissor(0);
        if (discard) gl.enable(RASTERIZER_DISCARD);
        gl.mask(0, mask[0], mask[1], mask[2], mask[3]);
        o->marker_drawn = 1;
        status = 1;
        if (readback) {
            if (o->default_read_buffer != BACK) gl.read_buffer(BACK);
            status = capture(token, o);
            if (o->default_read_buffer != BACK) gl.read_buffer((Enum)o->default_read_buffer);
        }
        if (changed_draw) {
            if (slots_used > 1) gl.draws(slots_used, gl.draw_slots);
            else gl.draw_buffer(gl.draw_slots[0]);
        }
    }
    gl.fbo(READ_FBO, (unsigned)o->read_fbo);
    gl.fbo(DRAW_FBO, (unsigned)o->draw_fbo);
done:
    o->qpc_done = count_time();
    return status;
}
