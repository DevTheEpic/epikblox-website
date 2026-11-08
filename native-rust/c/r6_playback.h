#ifndef EPIK_R6_PLAYBACK_H
#define EPIK_R6_PLAYBACK_H
#include <stdint.h>
typedef struct { float position[3], rotation[4]; } R6Node;
typedef struct { int node, width; unsigned count; const float *times, *values; } R6Track;
typedef struct { float duration; int loops, gait; unsigned count; const R6Track *tracks; } R6Clip;
typedef struct R6Playback R6Playback;
typedef struct {
    int body, dance, hold, attack_clip, slot;
    uint64_t dance_sequence, attack_sequence;
    float dance_age, speed, y, vy, dt;
    int walking, climbing, idle, walk_clip;
} R6Frame;
R6Playback *ep_r6_create(unsigned clip_count);
void ep_r6_free(R6Playback *state);
void ep_r6_animate(R6Playback *state, const R6Clip *clips, const R6Node *rest,
                   const R6Frame *frame, R6Node *pose);
#endif
