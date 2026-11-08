// Headless regression check. Build on Linux using the command in the CI workflow.
#include "c/game_hud.c"
#include "c/audio.c"
#include <assert.h>

static unsigned int recorded_frames;
static int recorded_signal;
void ep_diag_audio(unsigned int frames, int signal) {
    recorded_frames += frames;
    recorded_signal = signal;
}
static void check_mix_diagnostics(void) {
    float stereo[32] = {0};
    diagnostic_mix(stereo,16);
    assert(recorded_frames==16 && recorded_signal==0);
    stereo[1]=.15f;
    diagnostic_mix(stereo,16);
    assert(recorded_frames==32 && recorded_signal==1);
    assert(stereo[1]==.15f);
}

static unsigned int next_alias;
static bool playing[25], minimized;
static float last_pan, last_volume;

bool IsSoundValid(Sound sound) { return sound.frameCount > 0; }
bool IsSoundPlaying(Sound sound) { return playing[sound.frameCount]; }
Sound LoadSoundAlias(Sound source) {
    assert(IsSoundValid(source));
    assert(next_alias < 24);
    return (Sound){.frameCount=++next_alias};
}
void UnloadSoundAlias(Sound sound) { playing[sound.frameCount]=false; }
void PlaySound(Sound sound) { playing[sound.frameCount]=true; }
void StopSound(Sound sound) { playing[sound.frameCount]=false; }
void SetSoundVolume(Sound sound, float gain) { (void)sound; last_volume=gain; }
void SetSoundPan(Sound sound, float pan) { (void)sound; last_pan=pan; }
void SetSoundPitch(Sound sound, float pitch) { (void)sound; assert(pitch>0); }
bool IsWindowMinimized(void) { return minimized; }
bool IsWindowHidden(void) { return false; }

static void check_hud(void) {
    // Values produced by the retained core-ui-2017-port.js healthColorTransfer.
    assert(health_color(0.f)==0xff1c00ff);
    assert(health_color(.1f)==0xff1c00ff);
    assert(health_color(.25f)==0xf25c06ff);
    assert(health_color(.5f)==0xfaeb00ff);
    assert(health_color(.61f)==0xc4e81aff);
    assert(health_color(.7f)==0x4cf454ff);
    assert(health_color(.8f)==0x1bfc6bff);
    assert(health_color(1.f)==0x1bfc6bff);
    assert(ep_hud_fade(30.f,30.f)==1.f);
    assert(fabsf(ep_hud_fade(30.4f,30.f)-.5f)<.00001f);
    assert(ep_hud_fade(31.f,30.f)==0.f);
}
static void check_cues(void) {
    assert(event_cue("equip","","",1,0)==-1);
    assert(event_cue("equip","","",2,0)==EQUIP);
    assert(event_cue("sword","","",2,1)==LUNGE);
    assert(event_cue("sword","","",2,0)==SLASH);
    assert(event_cue("projectile","pellet","",0,0)==PELLET);
    assert(event_cue("projectile","superball","",0,0)==BOING);
    assert(event_cue("projectile","paintball","",0,0)==PAINT);
    assert(event_cue("bounce","","boing",0,0)==BOING);
    assert(event_cue("bounce","","",0,0)==-1);
    assert(event_cue("build","","",0,0)==BUILD);
    assert(event_cue("moon-impact","","",0,0)==MOON);
    assert(event_cue("explosion","","",0,0)==EXPLOSION);
    assert(strcmp(clips[ROCKET].file,"RocketWhoosh.wav")==0);
    assert(strcmp(clips[EXPLOSION].file,"collide.wav")==0);
    assert(gain_at(&clips[ROCKET],181)==0);
    assert(fabsf(gain_at(&clips[ROCKET],48)-.35f)<.00001f);
    assert(gain_at(&clips[ROCKET],NAN)==0);
}
static void check_loop_lifetime(void) {
    ready=true;
    clips[ROCKET].source=(Sound){.frameCount=1};
    clips[WALK].source=(Sound){.frameCount=1};
    ep_audio_begin();
    ep_audio_rocket(8,24,-1);
    assert(next_alias==1 && playing[1] && last_pan==-1);
    ep_audio_end();
    ep_audio_begin();
    ep_audio_rocket(8,48,.5f);
    assert(next_alias==1 && playing[1] && last_pan==.5f);
    assert(fabsf(last_volume-.35f)<.00001f);
    ep_audio_step("player-1",16,8,0);
    assert(next_alias==2 && playing[2]);
    ep_audio_end();
    ep_audio_begin();
    ep_audio_step("player-1",14,8,0);
    ep_audio_end();
    assert(!playing[1] && playing[2]);
    minimized=true;
    ep_audio_begin();
    assert(!playing[2]);
    ep_audio_step("player-1",14,8,0);
    assert(!playing[2]);
    minimized=false;
    ep_audio_begin();
    ep_audio_rocket(42,24,0);
    assert(playing[1]);
    ep_audio_idle();
    assert(!playing[1] && !audible);
}
static void check_placed_sound(void) {
    ready=true; minimized=false;
    clips[BUILD].source=(Sound){.frameCount=1};
    ep_audio_begin();
    ep_place_sound(2,"emitter",10,20,.5f,-.6f);
    assert(fabsf(last_volume-.25f)<.0001f && fabsf(last_pan+.6f)<.0001f);
    int index=-1;
    for(int i=0;i<24;i++)if(!strcmp(voices[i].owner,"sound:emitter"))index=i;
    assert(index>=0 && IsSoundPlaying(voices[index].sound));
    ep_audio_end();ep_audio_begin();
    ep_place_sound(2,"emitter",21,20,.5f,-.6f);
    ep_audio_end();
    assert(!voices[index].owner[0] && !IsSoundPlaying(voices[index].sound));
}
int main(void) {
    check_mix_diagnostics();
    check_hud();
    check_cues();
    check_loop_lifetime();check_placed_sound();
    puts("2017 HUD colors and fade, positional cues, and loop ownership passed.");
    return 0;
}
