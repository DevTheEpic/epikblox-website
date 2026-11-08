#ifndef EPIK_GAMEPLAY_MOTION_H
#define EPIK_GAMEPLAY_MOTION_H

/* Coordinates are in studs. The Rapier host supplies collision queries while
   this module owns the camera, input and locomotion rules from the web player. */
typedef struct { float x, y, z; } EpMotionVector;

void ep_motion_turn(float *yaw, float *pitch, float dx, float dy, float height,
                    float sensitivity, int first_person_or_shift_lock);
void ep_motion_orbit_keys(float *yaw, float *pitch, int turn, int tilt, float dt);
float ep_motion_zoom(float distance, float wheel, int zoom_steps);
void ep_motion_direction(float yaw, float right, float ahead, float *x, float *z);
float ep_motion_facing(float yaw, float x, float z, int climbing, float look_yaw, float dt);

typedef struct {
    EpMotionVector position, support;
    float input_x, input_z, launch_x, launch_z, vy, water_level;
    float anchor_x, anchor_z, toward_x, toward_z;
    int fly, swimming, climbing, stepping, jump, up, down;
} EpTravelInput;
typedef struct {
    EpMotionVector delta;
    float vy;
    int follows_slope;
} EpTravel;
EpTravel ep_motion_travel(const EpTravelInput *input, float dt);

/* Return 0 for clear, 1 for a penetrating contact with an outward correction,
   or -1 for an intersection without contact data. Sweep returns travel in studs. */
typedef int (*EpOverlapProbe)(const void *, EpMotionVector, EpMotionVector *);
typedef float (*EpSweepProbe)(const void *, EpMotionVector, EpMotionVector, float);
EpMotionVector ep_motion_camera_obstruction(const void *world, EpOverlapProbe overlap,
    EpSweepProbe sweep, EpMotionVector head, EpMotionVector desired, const EpMotionVector *last_safe,
    int *safe);
#endif
