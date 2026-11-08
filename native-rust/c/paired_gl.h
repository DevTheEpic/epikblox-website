#ifndef EPIKBLOX_PAIRED_GL_H
#define EPIKBLOX_PAIRED_GL_H

#include <stdint.h>

typedef struct EpPairGL {
    uint64_t qpc, frequency, qpc_done;
    uint64_t hwnd, expected_dc, current_dc, expected_rc, current_rc, dc_hwnd;
    uint64_t expected_glfw, current_glfw;
    int32_t fb_w, fb_h, window_w, window_h, client_w, client_h, dpi_x, dpi_y;
    int32_t viewport[4], scissor[4], scissor_on;
    int32_t read_fbo, draw_fbo, read_buffer, draw_buffer;
    int32_t default_read_buffer, default_draw_buffer, pack_pbo, pack_alignment;
    int32_t marker_drawn, readback, marker_matched;
    uint32_t byte_count;
    const unsigned char *rgba;
    int32_t gl_doublebuffer, pixel_format;
    uint32_t pixel_format_flags;
} EpPairGL;

// Init on the rendering thread immediately after creating the original window.
void ep_pair_gl_init(void);
void ep_pair_gl_close(void);
// 0 = GL_VENDOR, 1 = GL_RENDERER, 2 = GL_VERSION. Bounded printable text,
// owned by the module from init through close, empty when unavailable.
const char *ep_pair_driver(int field);
// Call after flushing scene/UI draws and before swapping the real surface.
// 1 = marker submitted, 2 = marker and full image available, negatives are errors.
// -1 context, -2 GL entry points, -3 surface, -4 arguments, -5 image/limit.
// Rows are bottom-up physical RGBA8; copy before next capture or close. An image
// with marker_matched=0 remains available for diagnosing the actual readback.
int ep_pair_stamp(uint32_t token, int readback, EpPairGL *out);

#endif
