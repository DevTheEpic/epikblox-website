#ifndef EPIKBLOX_DESKTOP_CAPTURE_H
#define EPIKBLOX_DESKTOP_CAPTURE_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
enum EpDesktopStatus {
    EP_DESKTOP_OK, EP_DESKTOP_WINDOW_UNAVAILABLE, EP_DESKTOP_UNFOCUSED, EP_DESKTOP_MINIMIZED,
    EP_DESKTOP_OCCLUDED, EP_DESKTOP_UNSUPPORTED_DISPLAY, EP_DESKTOP_UNAVAILABLE,
    EP_DESKTOP_NO_UPDATE, EP_DESKTOP_DISPLAY_CHANGED, EP_DESKTOP_PROTECTED,
    EP_DESKTOP_READ_TIMEOUT, EP_DESKTOP_TOO_LARGE, EP_DESKTOP_STALE, EP_DESKTOP_GEOMETRY_CHANGED,
    EP_DESKTOP_CANCELLED
};
typedef struct EpDesktopSample {
    int32_t status, hr, left, top, width, height;
    int64_t last_present_qpc, sampled_qpc, qpc_frequency;
    uint32_t accumulated_frames;
    const char *phase, *gate; // Static literals. Never contain neighboring window identifiers.
    int32_t client_known, foreground, maximized;
    int32_t overlap_x, overlap_y, overlap_w, overlap_h; // Relative to our client, clipped to saved pixels.

} EpDesktopSample;
typedef unsigned char *(*EpDesktopAllocate)(void *target, uint32_t bytes);
// All calls except ep_desktop_qpc belong to one worker. Acquire/Map have short time limits.
int64_t ep_desktop_qpc(void);
void *ep_desktop_create(uintptr_t hwnd, EpDesktopSample *status);
void ep_desktop_frame(void *state, int64_t request_qpc, EpDesktopAllocate allocate, void *target,
                      EpDesktopSample *sample);
void ep_desktop_destroy(void *state);
#ifdef __cplusplus
}
#endif
#endif
