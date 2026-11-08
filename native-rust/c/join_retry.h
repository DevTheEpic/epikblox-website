#ifndef EPIKBLOX_JOIN_RETRY_H
#define EPIKBLOX_JOIN_RETRY_H

#include <stdint.h>

/* Returns zero after the bounded retry sequence has been exhausted. */
unsigned ep_join_next_retry_ms(unsigned *attempts, uint64_t connected_ms);
int ep_join_transient_close(unsigned code);

#endif
