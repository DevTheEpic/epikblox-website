#ifndef EPIK_RENDER_PROBE_H
#define EPIK_RENDER_PROBE_H
#include <stdint.h>

void ep_render_probe_init(void);
void ep_render_probe_close(void);
void ep_render_probe_begin(void);
void ep_render_probe_flush(void);
void ep_render_probe_presented(void);
int ep_render_ready(void);
unsigned int ep_gl_check_asset(const char *tag, uint64_t asset_key);

#ifdef _WIN32
void ep_win_store_render_context(void);
int ep_win_render_context_matches(void);
#endif
#endif
