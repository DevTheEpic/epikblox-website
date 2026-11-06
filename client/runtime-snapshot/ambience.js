import * as T from 'three';
import {SONGS} from './boombox.js?v=12';

export const SKY_PRESETS=Object.freeze([
  {id:'dawn',label:'Dawn',hour:6.5},
  {id:'day',label:'Day',hour:14},
  {id:'sunset',label:'Sunset',hour:17.8},
  {id:'night',label:'Night',hour:0}
]);

export const FOG_DEFAULTS=Object.freeze({enabled:false,color:'#cfd8e3',near:30,far:160});
export const MUSIC_DEFAULTS=Object.freeze({song:null,volume:0.7,loop:true,failed:false});

const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

export function createAmbience({scene,dayNightSky,mapData,listener}) {
  const baseHour=mapData.clockHour;
  const fog=new T.Fog(FOG_DEFAULTS.color,FOG_DEFAULTS.near,FOG_DEFAULTS.far);
  const listeners=new Set();
  const state={
    fog:{...FOG_DEFAULTS},
    sky:{hour:null,tint:'#ffffff'},
    music:{...MUSIC_DEFAULTS}
  };
  let element=null,source=null,destroyed=false;

  function emit() {
    for(const listen of [...listeners])listen();
  }

  function setFog(options) {
    const near=clamp(Number(options.near)||0,0,5000);
    const far=Math.max(near+1,clamp(Number(options.far)||0,1,10000));
    state.fog={enabled:options.enabled===true,color:String(options.color||FOG_DEFAULTS.color),near,far};
    fog.color.set(state.fog.color);
    fog.near=near;
    fog.far=far;
    scene.userData.ambienceFog=state.fog.enabled?fog:null;
    scene.fog=state.fog.enabled?fog:null;
    emit();
  }

  function setSkyHour(hour) {
    if(hour===null||hour===undefined) {
      state.sky.hour=null;
      if(baseHour===undefined)delete mapData.clockHour;
      else mapData.clockHour=baseHour;
    } else {
      const value=clamp(Number(hour)||0,0,24)%24;
      state.sky.hour=value;
      mapData.clockHour=value;
    }
    emit();
  }

  function setSkyTint(color) {
    state.sky.tint=String(color||'#ffffff');
    dayNightSky.setTint(state.sky.tint);
    emit();
  }

  function releaseAudio() {
    if(element) {
      element.pause();
      element.removeAttribute('src');
      element.load();
      element=null;
    }
    if(source) {
      source.disconnect();
      source.gain.disconnect();
      source=null;
    }
  }

  function stopMusic() {
    releaseAudio();
    state.music.song=null;
    state.music.failed=false;
    emit();
  }

  function playMusic(id) {
    const song=SONGS.find(item=>item.id===id&&item.url);
    if(!song||destroyed)return false;
    releaseAudio();
    state.music.song=song.id;
    state.music.failed=false;
    const audio=new Audio();
    audio.preload='auto';
    audio.loop=state.music.loop;
    audio.src=song.url;
    const node=new T.Audio(listener);
    node.setMediaElementSource(audio);
    node.setVolume(state.music.volume);
    element=audio;
    source=node;
    audio.addEventListener('ended',()=>{
      if(element!==audio)return;
      stopMusic();
    });
    audio.addEventListener('error',()=>{
      if(element!==audio)return;
      releaseAudio();
      state.music.song=null;
      state.music.failed=true;
      emit();
    });
    listener.context.resume?.();
    audio.play().catch(error=>{
      if(element!==audio||error?.name==='AbortError')return;
      releaseAudio();
      state.music.song=null;
      state.music.failed=true;
      emit();
    });
    emit();
    return true;
  }

  function setVolume(value) {
    state.music.volume=clamp(Number(value)||0,0,1);
    source?.setVolume(state.music.volume);
    emit();
  }

  function setLoop(value) {
    state.music.loop=value===true;
    if(element)element.loop=state.music.loop;
    emit();
  }

  function reset() {
    setFog(FOG_DEFAULTS);
    setSkyHour(null);
    setSkyTint('#ffffff');
    stopMusic();
  }

  return {
    get state() {return state;},
    songs:()=>SONGS.filter(item=>item.url),
    subscribe(listen) {
      listeners.add(listen);
      return ()=>listeners.delete(listen);
    },
    setFog,
    setSkyHour,
    setSkyTint,
    playMusic,
    stopMusic,
    setVolume,
    setLoop,
    reset,
    destroy() {
      if(destroyed)return;
      reset();
      destroyed=true;
      listeners.clear();
      delete scene.userData.ambienceFog;
    }
  };
}
