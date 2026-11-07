#include "raylib.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <math.h>
static struct {const char *name;const char *file;Sound voices[4];int next;} effects[]={
    {"jump","jump.wav"},{"fall","fall.wav"},{"equip","unsheath.wav"},{"sword","swordslash.wav"},{"lunge","swordlunge.wav"},
    {"rocket","Rocket_shot.wav"},{"sling","SlingshotFire.wav"},{"boing","SuperballBoing.wav"},{"explosion","bass.wav"},
    {"death","uuhhh.wav"},{"paint","paintball.wav"},{"tick","clickfast.wav"},{"collide","collide.wav"},{"drink","drink.ogg"},{"open","open.ogg"}
};
static Music walking;static int ready,walk_ready;
void ep_audio_init(const char *assets){
    if(getenv("EPIK_NO_AUDIO"))return;
    InitAudioDevice();ready=IsAudioDeviceReady();if(!ready)return;
    char file[4096];for(unsigned int i=0;i<sizeof(effects)/sizeof(effects[0]);i++){
        snprintf(file,sizeof(file),"%s/audio/%s",assets,effects[i].file);if(!FileExists(file))continue;
        effects[i].voices[0]=LoadSound(file);if(IsSoundValid(effects[i].voices[0]))for(int j=1;j<4;j++)effects[i].voices[j]=LoadSoundAlias(effects[i].voices[0]);
    }
    snprintf(file,sizeof(file),"%s/audio/walk.mp3",assets);if(FileExists(file)){walking=LoadMusicStream(file);walk_ready=IsMusicValid(walking);if(walk_ready){walking.looping=true;}}
}
void ep_audio_play(const char *name,float volume,float pan,float pitch){
    if(!ready||volume<=.001f)return;
    for(unsigned int i=0;i<sizeof(effects)/sizeof(effects[0]);i++)if(!strcmp(name,effects[i].name)){
        Sound sound=effects[i].voices[effects[i].next++%4];if(!IsSoundValid(sound))return;
        SetSoundVolume(sound,fminf(1,fmaxf(0,volume)));SetSoundPan(sound,fminf(1,fmaxf(0,pan)));SetSoundPitch(sound,fminf(2,fmaxf(.25f,pitch)));PlaySound(sound);return;
    }
}
void ep_audio_walk(float speed,int grounded){
    if(!ready||!walk_ready)return;
    if(grounded&&speed>.2f){if(!IsMusicStreamPlaying(walking))PlayMusicStream(walking);SetMusicVolume(walking,.3f);SetMusicPitch(walking,fminf(1.8f,fmaxf(.5f,speed/16)));UpdateMusicStream(walking);}else if(IsMusicStreamPlaying(walking))StopMusicStream(walking);
}
void ep_audio_stop(void){if(ready){if(walk_ready)StopMusicStream(walking);for(unsigned int i=0;i<sizeof(effects)/sizeof(effects[0]);i++)for(int j=0;j<4;j++)if(IsSoundValid(effects[i].voices[j]))StopSound(effects[i].voices[j]);}}
void ep_audio_close(void){if(!ready)return;ep_audio_stop();if(walk_ready)UnloadMusicStream(walking);for(unsigned int i=0;i<sizeof(effects)/sizeof(effects[0]);i++){for(int j=1;j<4;j++)if(IsSoundValid(effects[i].voices[j]))UnloadSoundAlias(effects[i].voices[j]);if(IsSoundValid(effects[i].voices[0]))UnloadSound(effects[i].voices[0]);}CloseAudioDevice();ready=walk_ready=0;}
