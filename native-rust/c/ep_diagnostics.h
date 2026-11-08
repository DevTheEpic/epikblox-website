#ifndef EPIK_DIAGNOSTICS_H
#define EPIK_DIAGNOSTICS_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* Stages describe the foreground render thread only. Background workers emit
   events without changing the foreground stage. Keep this enum paired with
   the stage names in src/diagnostics.rs. */
enum EpDiagnosticStage {
    EP_DIAG_STARTUP = 0, EP_DIAG_CONTEXT = 1, EP_DIAG_POLL = 2,
    EP_DIAG_MESSAGES = 3, EP_DIAG_SIMULATION = 4, EP_DIAG_DRAW = 5,
    EP_DIAG_DRAW_WORLD = 6, EP_DIAG_GPU_TEXTURE = 7, EP_DIAG_GPU_MESH = 8,
    EP_DIAG_PRESENT = 9, EP_DIAG_PRESENTED = 10, EP_DIAG_CAPTURE = 11,
    EP_DIAG_LOADING = 12, EP_DIAG_CLOSE = 13
};
int ep_diag_enabled(void);
void ep_diag_stage(int stage);
void ep_diag_window(int minimized,int focused,int width,int height);
void ep_diag_gpu(const char *vendor,const char *renderer,const char *version);
/* Only fixed internal event names are accepted. Hash filenames before sending. */
void ep_diag_event(const char *tag,uint64_t key,int64_t value);
uint64_t ep_diag_asset_key(const char *internal_key);
void ep_diag_drawing_asset(uint64_t key);
void ep_diag_audio(unsigned int frames,int signal_seen);
#ifdef __cplusplus
}
#endif
#endif
