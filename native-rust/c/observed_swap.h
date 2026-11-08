#ifndef EPIKBLOX_OBSERVED_SWAP_H
#define EPIKBLOX_OBSERVED_SWAP_H
#include <stdint.h>
int ep_observe_next_swap(void);
int ep_take_swap_result(uintptr_t *dc, int *accepted, unsigned long *error);
#endif
