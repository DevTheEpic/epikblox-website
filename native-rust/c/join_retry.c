#include "join_retry.h"

/* From client/runtime-snapshot/join-retry.js. Brief connections keep the
   current budget. A connection stable for 30 seconds earns a fresh budget. */
unsigned ep_join_next_retry_ms(unsigned *attempts, uint64_t connected_ms)
{
    static const unsigned delays[] = {1000, 2000, 4000, 8000, 15000};
    if (connected_ms >= 30000) *attempts = 0;
    if (*attempts >= sizeof(delays) / sizeof(delays[0])) return 0;
    return delays[(*attempts)++];
}

int ep_join_transient_close(unsigned code)
{
    switch (code) {
    case 0: case 1001: case 1005: case 1006:
    case 1011: case 1012: case 4005:
        return 1;
    default:
        return 0;
    }
}
