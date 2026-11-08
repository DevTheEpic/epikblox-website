// Browser sources: animation-transitions.js, motion92.js, dance-playback.js,
// gameplay-72.js. R6 body and equipped shoulder tracks blend independently.
#include "r6_playback.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct { float from, weight, time, rate; int active; } Action;
typedef struct { int target; float elapsed, duration; } Lane;
struct R6Playback {
    unsigned count;
    Lane body, tool;
    uint64_t dance_sequence, cancelled_dance, attack;
    int slot, has_y;
    float last_y;
    Action actions[];  // full-body, armed-body, and shoulder-only actions
};

R6Playback *ep_r6_create(unsigned count) {
    if (count == 0 || count > 256) return NULL;
    R6Playback *state = calloc(1, sizeof(*state) + 3 * count * sizeof(Action));
    if (state) {
        state->count = count;
        state->body.target = state->tool.target = -1;
    }
    return state;
}
void ep_r6_free(R6Playback *state) { free(state); }

static float clamp01(float t) { return fmaxf(0, fminf(1, t)); }
static void slerp(float *out, const float *a, const float *b, float t) {
    float dot = 0;
    for (int i = 0; i < 4; ++i) dot += a[i] * b[i];
    float sign = dot < 0 ? -1 : 1;
    dot = fminf(fabsf(dot), 1);
    float left = 1-t, right = t;
    if (dot < .9995f) {
        float angle = acosf(dot), divisor = sinf(angle);
        left = sinf((1-t)*angle)/divisor;
        right = sinf(t*angle)/divisor;
    }
    float length = 0;
    for (int i=0; i<4; ++i) {
        out[i] = left*a[i] + sign*right*b[i];
        length += out[i]*out[i];
    }
    float norm = sqrtf(length);
    for (int i=0; i<4; ++i) out[i] /= norm;
}

static void blend(float *out, const float *a, const float *b, int width, float t) {
    if (width == 4) slerp(out,a,b,t);
    else for (int i=0; i<3; ++i) out[i]=a[i]+(b[i]-a[i])*t;
}

static void sample_track(const R6Track *track, float time, float *out) {
    unsigned lo=0, hi=track->count;
    while (lo<hi) {
        unsigned mid=lo+(hi-lo)/2;
        if (track->times[mid]<=time) lo=mid+1;
        else hi=mid;
    }
    unsigned a=lo?lo-1:0, b=lo<track->count?lo:a;
    float span=track->times[b]-track->times[a];
    float t=span>0?clamp01((time-track->times[a])/span):0;
    blend(out,track->values+a*track->width,track->values+b*track->width,track->width,t);
}

static void transition(Lane *lane, Action *actions, unsigned start, unsigned end,
                       int next, float duration) {
    if (lane->target==next) return;
    int populated=0;
    for (unsigned i=start; i<end; ++i) {
        if (actions[i].active) {
            populated=1;
            actions[i].from=actions[i].weight;
        }
    }
    if (next>=0 && !actions[next].active) {
        actions[next]=(Action){.rate=1,.active=1};
    }
    lane->duration=(!populated && start==0)?0:duration;
    lane->elapsed=0;
    lane->target=next;
}

static void advance_lane(Lane *lane, Action *actions, unsigned start, unsigned end, float dt) {
    lane->elapsed+=dt;
    float t=lane->duration>0?clamp01(lane->elapsed/lane->duration):1;
    float w=t*t*(3-2*t);
    for (unsigned i=start;i<end;++i) {
        Action *action=&actions[i];
        if (!action->active) continue;
        int target=(int)i==lane->target;
        action->weight=action->from+((float)target-action->from)*w;
        action->time+=dt*action->rate;
        if (!target && t==1) action->active=0;
    }
}

void ep_r6_animate(R6Playback *s,const R6Clip *clips,const R6Node *rest,
                   const R6Frame *f,R6Node *pose) {
    unsigned n=s->count;
    float dt=fmaxf(0,f->dt);
    if (!f->idle) {
        if (f->dance_sequence>s->cancelled_dance) s->cancelled_dance=f->dance_sequence;
    }
    int dancing=f->idle && f->dance>=0 && f->dance_sequence>s->cancelled_dance;
    int clip=dancing?f->dance:f->body;
    int body=clip+(f->slot?(int)n:0);
    int old=s->body.target;
    int equipped=f->slot!=s->slot;
    if (old!=body) {
        int old_clip=old<0?-1:old%(int)n;
        int carry=old>=0 && clips[old_clip].gait && clips[clip].gait;
        float previous=old>=0?s->actions[old].time:0;
        transition(&s->body,s->actions,0,2*n,body,equipped?.45f:carry?.2f:.32f);
        if (carry && clips[old_clip].duration>0)
            s->actions[body].time=fmodf(previous/clips[old_clip].duration,1)*clips[clip].duration;
        else if (old_clip==clip) s->actions[body].time=previous;
    }
    if (dancing && s->dance_sequence!=f->dance_sequence) {
        s->dance_sequence=f->dance_sequence;
        s->actions[body].time=fmaxf(0,f->dance_age);
    }
    s->actions[body].rate=1;
    if (!dancing && f->walking)
        s->actions[body].rate=fminf(2,fmaxf(0,f->speed)/(clip==f->walk_clip?8:16));
    if (!dancing && f->climbing) {
        float vy=(s->has_y && dt>0 && dt<.2f)?(f->y-s->last_y)/dt:f->vy;
        s->actions[body].rate=fabsf(vy)<.05f?0:fminf(2,fabsf(vy)/9);
    }
    s->last_y=f->y;
    s->has_y=1;
    int hold=f->slot && f->hold>=0?2*(int)n+f->hold:-1;
    if (equipped) transition(&s->tool,s->actions,2*n,3*n,hold,.45f);
    s->slot=f->slot;
    int tool=s->tool.target;
    if (tool>=0 && tool!=hold && s->actions[tool].time>=clips[tool%n].duration)
        transition(&s->tool,s->actions,2*n,3*n,hold,.3f);
    if (hold>=0 && f->attack_sequence && f->attack_sequence!=s->attack && f->attack_clip>=0) {
        tool=2*(int)n+f->attack_clip;
        transition(&s->tool,s->actions,2*n,3*n,tool,.16f);
        s->actions[tool].time=0;
    }
    s->attack=f->attack_sequence;
    advance_lane(&s->body,s->actions,0,2*n,dt);
    advance_lane(&s->tool,s->actions,2*n,3*n,dt);
    float sums[9][2]={{0}};
    memcpy(pose,rest,9*sizeof(*pose));
    for (unsigned i=0;i<3*n;++i) {
        Action *action=&s->actions[i];
        if (!action->active || action->weight<=0) continue;
        const R6Clip *c=&clips[i%n];
        float time=c->loops && c->duration>0?fmodf(action->time,c->duration):fminf(action->time,c->duration);
        for (unsigned j=0;j<c->count;++j) {
            const R6Track *track=&c->tracks[j];
            if ((i>=2*n && track->node!=5)||(i>=n && i<2*n && track->node==5)) continue;
            float value[4];
            sample_track(track,time,value);
            float *dest=track->width==4?pose[track->node].rotation:pose[track->node].position;
            float *sum=&sums[track->node][track->width==4];
            *sum+=action->weight;
            blend(dest,dest,value,track->width,action->weight/ *sum);
        }
    }
    for (int i=0;i<9;++i) {
        if (sums[i][0]<1) blend(pose[i].position,rest[i].position,pose[i].position,3,sums[i][0]);
        if (sums[i][1]<1) blend(pose[i].rotation,rest[i].rotation,pose[i].rotation,4,sums[i][1]);
    }
}
