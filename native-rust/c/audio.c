#include "raylib.h"
#include "ep_diagnostics.h"
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Source clips, gains and spatial falloff from browser combat-view.js and game.js.
typedef enum { JUMP, FALL, WALK, EQUIP, SLASH, LUNGE, ROCKET, PELLET, BOING,
               EXPLOSION, DEATH, PAINT, BUILD, TICK, MOON, DRINK, OPEN, CUE_COUNT } Cue;
typedef struct {
    const char *file;
    float gain, reference, maximum, rolloff;
    Sound source;
} Clip;
static Clip clips[CUE_COUNT] = {
    [JUMP]={"jump.wav",.7f,8,70,1.5f}, [FALL]={"fall.wav",.7f,8,70,1.5f},
    [WALK]={"walk.mp3",4,20,70,.6f}, [EQUIP]={"unsheath.wav",.7f,24,180,1},
    [SLASH]={"swordslash.wav",.7f,24,180,1}, [LUNGE]={"swordlunge.wav",.7f,24,180,1},
    [ROCKET]={"RocketWhoosh.wav",.7f,24,180,1}, [PELLET]={"SlingshotFire.wav",1.3f,24,180,1},
    [BOING]={"SuperballBoing.wav",1,24,180,1}, [EXPLOSION]={"collide.wav",.9f,35,180,1},
    [DEATH]={"uuhhh.wav",.7f,24,180,1}, [PAINT]={"paintball.wav",.7f,24,180,1},
    [BUILD]={"bass.wav",.7f,24,180,1}, [TICK]={"clickfast.wav",.7f,24,180,1},
    [MOON]={"Rocket-shot.wav",.7f,24,180,1}, [DRINK]={"drink.ogg",.5f,8,60,1.5f},
    [OPEN]={"open.ogg",.5f,8,60,1.5f}
};
// Each alias has its own playback position but shares the decoded sample.
// Loop ownership follows actor/projectile identity and is retired each frame.
typedef struct {
    Sound sound;
    Cue cue;
    char owner[132];
    bool seen;
} Voice;
static Voice voices[24];
static bool ready, audible;
static float master_volume=1;

void ep_audio_volume(float volume) {
    master_volume=fmaxf(0,fminf(1,volume));
    if(ready) SetMasterVolume(master_volume);
}
// This runs on the device mixer thread even when the render thread is blocked.
// Sample the mixed signal without allocating, locking or modifying audio.
static void diagnostic_mix(void *buffer, unsigned frames) {
    const float *samples = buffer;
    int signal = 0;
    if (samples && frames) {
        unsigned stride = frames / 16 + 1;
        for (unsigned i=0; i<frames; i+=stride) {
            if (fabsf(samples[2*i]) > 0.0001f || fabsf(samples[2*i+1]) > 0.0001f) { signal = 1; break; }
        }
    }
    ep_diag_audio(frames,signal);
}
static bool mixer_probe;
void ep_audio_init(const char *assets) {
    if(getenv("EPIK_NO_AUDIO")) {ep_diag_event("audio_disabled",0,0); return;}
    InitAudioDevice();
    ready=IsAudioDeviceReady();
    ep_diag_event("audio_device",0,ready);
    if(!ready) return;
    mixer_probe = ep_diag_enabled()!=0;
    if (mixer_probe) AttachAudioMixedProcessor(diagnostic_mix);
    SetMasterVolume(master_volume);
    for(int i=0;i<CUE_COUNT;i++) {
        char path[4096];
        snprintf(path,sizeof(path),"%s/audio/%s",assets,clips[i].file);
        if(FileExists(path)) clips[i].source=LoadSound(path);
    }
}
static float gain_at(const Clip *clip,float distance) {
    // Web Audio's default inverse distance model, capped by gameplay audibility.
    if(!isfinite(distance) || distance > clip->maximum) return 0;
    float excess=fmaxf(0,distance-clip->reference);
    return clip->gain * clip->reference / (clip->reference + clip->rolloff*excess);
}
static void play_gain(Cue cue,const char *owner,float gain,float pan,float pitch) {
    if(!ready || !audible || !IsSoundValid(clips[cue].source)) return;
    if(gain<=0) return;
    Voice *voice=NULL;
    for(size_t i=0;i<sizeof(voices)/sizeof(voices[0]);i++) {
        Voice *candidate=&voices[i];
        if(owner && candidate->owner[0] && candidate->cue==cue && !strcmp(candidate->owner,owner)) {
            voice=candidate;
            break;
        }
        if(!voice && !candidate->owner[0] && (!IsSoundValid(candidate->sound) || !IsSoundPlaying(candidate->sound))) voice=candidate;
    }
    if(!voice) return;
    if(!IsSoundValid(voice->sound) || voice->cue!=cue) {
        if(IsSoundValid(voice->sound)) UnloadSoundAlias(voice->sound);
        voice->sound=LoadSoundAlias(clips[cue].source);
        voice->cue=cue;
    }
    if(!IsSoundValid(voice->sound)) return;
    if(owner) snprintf(voice->owner,sizeof(voice->owner),"%s",owner);
    voice->seen=true;
    SetSoundVolume(voice->sound,gain);
    SetSoundPan(voice->sound,fmaxf(-1,fminf(1,pan)));
    SetSoundPitch(voice->sound,pitch);
    if(!IsSoundPlaying(voice->sound)) PlaySound(voice->sound);
}
static void play(Cue cue,const char *owner,float distance,float pan,float pitch) {
    play_gain(cue,owner,gain_at(&clips[cue],distance),pan,pitch);
}
void ep_place_sound(int clip,const char *id,float distance,float radius,float gain,float pan) {
    static const Cue choices[]={TICK,BOING,BUILD,EXPLOSION};
    if(clip<0||clip>=4||radius<=0||distance>=radius||gain<=0)return;
    char owner[96];snprintf(owner,sizeof(owner),"sound:%s",id);
    play_gain(choices[clip],owner,gain*(1-distance/radius),pan,1);
}
void ep_audio_stop(void) {
    if(!ready) return;
    for(size_t i=0;i<sizeof(voices)/sizeof(voices[0]);i++) {
        if(IsSoundValid(voices[i].sound)) StopSound(voices[i].sound);
        voices[i].owner[0]='\0';
    }
}
void ep_audio_idle(void) {
    if(audible) ep_audio_stop();
    audible=false;
}
void ep_audio_begin(void) {
    if(!ready) return;
    bool visible=!IsWindowMinimized() && !IsWindowHidden();
    if(audible && !visible) ep_audio_stop();
    audible=visible;
    for(size_t i=0;i<sizeof(voices)/sizeof(voices[0]);i++) voices[i].seen=false;
}
void ep_audio_end(void) {
    if(!ready) return;
    for(size_t i=0;i<sizeof(voices)/sizeof(voices[0]);i++) {
        Voice *v=&voices[i];
        if(v->owner[0] && !v->seen) {
            StopSound(v->sound);
            v->owner[0]='\0';
        }
    }
}
void ep_audio_step(const char *actor,float speed,float distance,float pan) {
    if(actor && *actor && speed>.5f) play(WALK,actor,distance,pan,fmaxf(.65f,fminf(1.4f,speed/16)));
}
void ep_audio_rocket(uint64_t id,float distance,float pan) {
    char owner[32];
    snprintf(owner,sizeof(owner),"%llu",(unsigned long long)id);
    play(ROCKET,owner,distance,pan,1);
}
static int event_cue(const char *op,const char *kind,const char *sound,int slot,int lunge) {
    if(!strcmp(op,"jump")) return JUMP;
    if(!strcmp(op,"fall")) return FALL;
    if(!strcmp(op,"equip")) return slot==2 ? EQUIP:-1;
    if(!strcmp(op,"sword")) return lunge?LUNGE:SLASH;
    if(!strcmp(op,"death")) return DEATH;
    if(!strcmp(op,"explosion")) return EXPLOSION;
    if(!strcmp(op,"bomb-tick")) return TICK;
    if(!strcmp(op,"build")) return BUILD;
    if(!strcmp(op,"moon-impact")) return MOON;
    if(!strcmp(op,"bounce")) return !strcmp(sound,"boing")?BOING:-1;
    if(!strcmp(op,"projectile")) {
        if(!strcmp(kind,"pellet") || !strcmp(kind,"slingshot")) return PELLET;
        if(!strcmp(kind,"superball")) return BOING;
        if(!strcmp(kind,"paintball")) return PAINT;
    }
    if(!strcmp(op,"drink")) return DRINK;
    if(!strcmp(op,"open")) return OPEN;
    if(!strcmp(op,"cola")) return !strcmp(sound,"open")?OPEN:DRINK;
    return -1;
}
void ep_audio_event(const char *op,const char *kind,const char *sound,int slot,int lunge,float distance,float pan) {
    int cue=event_cue(op,kind,sound,slot,lunge);
    if(cue>=0) play((Cue)cue,NULL,distance,pan,1);
}
void ep_audio_close(void) {
    if(!ready) return;
    if(mixer_probe) {DetachAudioMixedProcessor(diagnostic_mix);mixer_probe=false;}
    ep_audio_stop();
    for(size_t i=0;i<sizeof(voices)/sizeof(voices[0]);i++) {
        if(IsSoundValid(voices[i].sound)) UnloadSoundAlias(voices[i].sound);
    }
    memset(voices,0,sizeof(voices));
    for(int i=0;i<CUE_COUNT;i++) {
        if(IsSoundValid(clips[i].source)) UnloadSound(clips[i].source);
        clips[i].source=(Sound){0};
    }
    CloseAudioDevice();
    ready=audible=false;
}
