#include "gameplay_motion.h"
#include <math.h>

static const float pi = 3.14159265358979323846f;
static float clampf_(float value, float low, float high) {
    return fminf(high, fmaxf(low, value));
}
static float wrap_yaw(float yaw) {
    float angle = fmodf(yaw, 2.0f * pi);
    return angle < 0 ? angle + 2.0f * pi : angle;
}

/* right-drag100.js measures drag against canvas.clientHeight. Scale drag by client height
   so the same fraction of the viewport yields the same orbit. */
void ep_motion_turn(float *yaw, float *pitch, float dx, float dy, float height,
                    float sensitivity, int first_person_or_shift_lock) {
    if (!isfinite(dx) || !isfinite(dy) || !isfinite(height) || height <= 0 || !isfinite(sensitivity)) return;
    float speed = 2.0f * pi * 1.2f * clampf_(sensitivity, 0.05f, 5.0f) / height;
    if (first_person_or_shift_lock) speed *= 0.6f;
    float limit = pi / 2.0f - (first_person_or_shift_lock ? 0.09f : 0.000001f);
    *yaw = wrap_yaw(*yaw + dx * speed);
    *pitch = clampf_(*pitch - dy * speed, -limit, limit);
}

/* arrow-camera.js and classic-camera-controls.js */
void ep_motion_orbit_keys(float *yaw, float *pitch, int turn, int tilt, float dt) {
    if ((!turn && !tilt) || !isfinite(dt)) return;
    float step = 2.2f * clampf_(dt, 0, 0.05f);
    *yaw = wrap_yaw(*yaw + turn * step);
    *pitch = clampf_(*pitch + tilt * step, -pi / 2.0f + 0.09f, pi / 2.0f - 0.09f);
}
float ep_motion_zoom(float distance, float wheel, int zoom_steps) {
    if (!isfinite(wheel)) wheel = 0;
    /* One wheel notch corresponds to a 120-unit Windows wheel delta. */
    float factor = expf(0.0015f * clampf_(-wheel * 120.0f, -500.0f, 500.0f));
    if (factor != 1.0f) {
        float next = distance * factor;
        if (distance <= 0.7f && factor > 1.0f) next = 3.0f;
        if (distance > 0.7f && factor < 1.0f && next < 1.5f) next = 0.05f;
        distance = clampf_(next, 0.05f, 160.0f);
    }
    if (zoom_steps != 0)
        distance = clampf_(distance * (zoom_steps > 0 ? 0.8f : 1.25f), 0.05f, 160.0f);
    return distance;
}

/* game.js combines the camera-relative planar axes before clamping the vector. */
void ep_motion_direction(float yaw, float right, float ahead, float *x, float *z) {
    float scale = 1.0f / fmaxf(1.0f, hypotf(right, ahead));
    *x = (right * cosf(yaw) + ahead * sinf(yaw)) * scale;
    *z = (right * sinf(yaw) - ahead * cosf(yaw)) * scale;
}
float ep_motion_facing(float yaw, float x, float z, int climbing, float look_yaw, float dt) {
    if (isfinite(look_yaw)) return look_yaw;
    if (!climbing && hypotf(x, z) > 0.05f) {
        float difference = atan2f(x, z) - yaw;
        float shortest = atan2f(sinf(difference), cosf(difference));
        yaw += clampf_(shortest, -20.0f * dt, 20.0f * dt);
    }
    return yaw;
}

/* physics.js stepActor: character travel before the swept Rapier movement. */
EpTravel ep_motion_travel(const EpTravelInput *a, float dt) {
    EpTravel out = {0};
    if (a->fly) out.vy = (a->up - a->down) * 40.0f;
    else if (a->swimming) {
        float float_y = a->water_level - 3.2f + (a->jump ? 1.5f : 0);
        out.vy = clampf_(a->vy + ((float_y - a->position.y) * 30.0f - a->vy * 9.0f) * dt, -18.0f, 12.0f);
    } else if (a->climbing) {
        float along = a->input_x * a->toward_x + a->input_z * a->toward_z;
        out.vy = clampf_(along, -1, 1) * 16.0f * 0.7f;
    } else out.vy = a->stepping ? 0 : fmaxf(-180.0f, a->vy - 196.2f * dt);

    float speed = a->fly ? 48.0f : a->swimming ? 11.0f : 16.0f;
    out.delta.x = (a->input_x * speed + a->launch_x) * dt;
    out.delta.z = (a->input_z * speed + a->launch_z) * dt;
    out.delta.y = out.vy * dt;
    if (a->climbing) {
        out.delta.x = a->anchor_x - a->position.x;
        out.delta.z = a->anchor_z - a->position.z;
    }
    out.follows_slope = a->support.y >= 0.4991337f && a->support.y < 0.99999f &&
        out.vy <= 0 && !a->swimming && !a->climbing && !a->fly && !a->stepping;
    if (out.follows_slope)
        out.delta.y = -(a->support.x * out.delta.x + a->support.z * out.delta.z) / a->support.y;
    return out;
}

/* camera-obstruction.js: separate starting overlaps, sweep the camera sphere
   from the real head, and recover from colliders moving into the viewpoint. */
static int separate(const void *world, EpOverlapProbe overlap, EpMotionVector *point) {
    EpMotionVector correction;
    for (int i = 0; i < 12; ++i) {
        int hit = overlap(world, *point, &correction);
        if (!hit) return 1;
        if (hit < 0) return 0;
        point->x += correction.x;
        point->y += correction.y;
        point->z += correction.z;
    }
    return !overlap(world, *point, &correction);
}
EpMotionVector ep_motion_camera_obstruction(const void *world, EpOverlapProbe overlap,
    EpSweepProbe sweep, EpMotionVector head, EpMotionVector desired, const EpMotionVector *last_safe,
    int *safe) {
    EpMotionVector out = head, correction;
    if (!separate(world, overlap, &out) && last_safe && !overlap(world, *last_safe, &correction)) out = *last_safe;
    EpMotionVector dir = {desired.x - out.x, desired.y - out.y, desired.z - out.z};
    float distance = sqrtf(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
    if (distance > 1e-6f) {
        dir.x /= distance;
        dir.y /= distance;
        dir.z /= distance;
        float travel = sweep(world, out, dir, distance);
        out.x += dir.x * travel;
        out.y += dir.y * travel;
        out.z += dir.z * travel;
    }
    *safe = separate(world, overlap, &out);
    if (!*safe && last_safe && !overlap(world, *last_safe, &correction)) {
        out = *last_safe;
        *safe = 1;
    }
    return out;
}
