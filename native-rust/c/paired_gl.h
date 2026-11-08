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
    uint64_t read_dc, read_dc_hwnd;
    int32_t read_dc_query, gdi_clip_type, gdi_clip[4], gdi_map_mode;
    int32_t gdi_marker_visible, gdi_center_visible;
    int32_t bound_read, bound_draw, selected_read, selected_draw, sample_buffers, samples;
    uint32_t read_completeness, draw_completeness;
    int32_t direct_status, blit_status, control_status, direct_bytes_changed;
    int32_t direct_white_samples, marker_expected_whites;
    uint32_t error_before, error_select, error_stamp, error_read, error_control, error_blit, error_restore;
    int32_t stereo, gdi_format_count, gdi_layer, gdi_pixel_type, gdi_dc_origin[2];
    int32_t wgl_format_query, wgl_draw_window, wgl_opengl, wgl_doublebuffer, wgl_stereo;
    int32_t wgl_swap_method, wgl_acceleration, wgl_multisample_query, wgl_sample_buffers, wgl_samples;
    uint32_t wgl_format_error, wgl_multisample_error;
} EpPairGL;

// Init on the rendering thread immediately after creating the original window.
void ep_pair_gl_init(void);
void ep_pair_gl_close(void);
// 0 = GL_VENDOR, 1 = GL_RENDERER, 2 = GL_VERSION. Bounded printable text,
// owned by the module from init through close, empty when unavailable.
const char *ep_pair_driver(int field);
// Call after flushing scene/UI draws and before swapping the real surface.
// 1 = marker submitted; 2 = token-validated GL_BACK; 3 = token-validated
// blit of the same GL_BACK. No image is returned for any other status.
// Negative: -1 context, -2 GL entry points, -3 surface, -4 arguments,
// -5 size/allocation, -6 probe GL error, -7 marker mismatch, -8 untouched
// destination, -9 unusable framebuffer/selector, -10 foreign WGL read drawable.
// glGetError is destructive; sampled captures record incoming and probe errors
// separately. RGBA8 rows are bottom-up; copy before next capture or close.
int ep_pair_stamp(uint32_t token, int readback, EpPairGL *out);

#endif
