// Native equivalents of map.js moving-part presentation and physics-quality.js
// projectile extrapolation. The authoritative collision state remains separate.
#include <math.h>
#include <stddef.h>

static void normalized(const float *q, float *out) {
    float len = sqrtf(q[0]*q[0] + q[1]*q[1] + q[2]*q[2] + q[3]*q[3]);
    for (int i = 0; i < 4; ++i) out[i] = q[i] / len;
}

void ep_world_part_pose(const float *start, const float *rotation,
                        const float *target, const float *target_rotation,
                        float age, float *position, float *orientation) {
    float distance2 = 0;
    for (int i = 0; i < 3; ++i) {
        float d = target[i] - start[i];
        distance2 += d*d;
    }
    float blend = distance2 > 400.0f ? 1.0f : -expm1f(-25.0f * fmaxf(0.0f, age));
    for (int i = 0; i < 3; ++i) position[i] = start[i] + blend * (target[i] - start[i]);
    float a[4], b[4], dot = 0;
    normalized(rotation, a);
    normalized(target_rotation, b);
    for (int i = 0; i < 4; ++i) dot += a[i] * b[i];
    if (dot < 0) {
        dot = -dot;
        for (int i = 0; i < 4; ++i) b[i] = -b[i];
    }
    float x = 1.0f - blend, y = blend;
    if (dot < 0.9995f) {
        float angle = acosf(dot), sine = sinf(angle);
        x = sinf(x * angle) / sine;
        y = sinf(y * angle) / sine;
    }
    for (int i = 0; i < 4; ++i) orientation[i] = x * a[i] + y * b[i];
    normalized(orientation, orientation);
}

void ep_world_projectile_pose(int kind, const float *start, const float *velocity,
                              float age, float clearance, float *position, float *direction) {
    float elapsed = fminf(0.25f, fmaxf(0.0f, age));
    float gravity = kind == 1 ? 0.0f : kind == 6 ? 106.2f : 196.2f;
    if (kind == 1 && clearance >= 0.0f) {
        float speed = sqrtf(velocity[0]*velocity[0] + velocity[1]*velocity[1] + velocity[2]*velocity[2]);
        if (speed > 0.0001f) elapsed = fminf(elapsed, fmaxf(0.0f, clearance - 0.03f) / speed);
    }
    for (int i = 0; i < 3; ++i) {
        position[i] = start[i] + velocity[i] * elapsed;
        direction[i] = velocity[i];
    }
    position[1] -= 0.5f * gravity * elapsed * elapsed;
    direction[1] -= gravity * elapsed;
}

// avatar-breakup.js launches six cosmetic bodies from the last animated pose.
void ep_fallen_velocity(int limb,const float *velocity,const float *impulse,float *linear,float *angular) {
    float angle = (float)limb * 1.0471975512f;
    float c = cosf(angle), s = sinf(angle);
    linear[0]=velocity[0]+impulse[0]+c*.8f;
    linear[1]=velocity[1]+impulse[1];
    linear[2]=velocity[2]+impulse[2]+s*.8f;
    angular[0]=c*1.2f; angular[1]=s*.6f; angular[2]=s*1.2f;
}
