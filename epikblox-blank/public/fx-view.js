import * as T from 'three';
import {PANEL_SONGS} from './panel-songs.js?v=1';

const COLOR=/^#[0-9a-f]{6}$/i;
const VOLUME=0.6;

const painters={
  checker(c) {
    for(let y=0;y<2;y++)for(let x=0;x<2;x++) {
      c.fillStyle=(x+y)%2?'#7a7a7a':'#d8d8d8';
      c.fillRect(x*32,y*32,32,32);
    }
  },
  brick(c) {
    c.fillStyle='#cfcfcf';
    c.fillRect(0,0,64,64);
    c.fillStyle='#8c8c8c';
    for(let row=0;row<4;row++) {
      const shift=row%2?16:0;
      for(let x=-32;x<64;x+=32)c.fillRect(x+shift+2,row*16+2,28,12);
    }
  },
  grid(c) {
    c.fillStyle='#bcbcbc';
    c.fillRect(0,0,64,64);
    c.fillStyle='#6a6a6a';
    c.fillRect(0,0,64,3);
    c.fillRect(0,0,3,64);
  },
  wood(c) {
    c.fillStyle='#b8b8b8';
    c.fillRect(0,0,64,64);
    c.fillStyle='#8e8e8e';
    for(let y=4;y<64;y+=10)c.fillRect(0,y,64,2+y%3);
  },
  noise(c) {
    for(let y=0;y<64;y+=4)for(let x=0;x<64;x+=4) {
      const v=120+(x*7+y*13+x*y)%100;
      c.fillStyle='rgb('+v+','+v+','+v+')';
      c.fillRect(x,y,4,4);
    }
  }
};

export function createFxView({skyScene,defaultSky,meshes}) {
  const hidden=new Set();
  const originals=new Map();
  const textures=new Map();
  let audio=null;

  function textureFor(name) {
    if(name==='daheckers'&&!textures.has(name)) {
      const texture=new T.TextureLoader().load('/assets/panel/daheckers.png');
      texture.wrapS=texture.wrapT=T.RepeatWrapping;
      texture.repeat.set(1,2);
      texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=8;
      textures.set(name,texture);
    }
    if(!textures.has(name)) {
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=64;
      painters[name](canvas.getContext('2d'));
      const texture=new T.CanvasTexture(canvas);
      texture.wrapS=texture.wrapT=T.RepeatWrapping;
      texture.repeat.set(1,2);
      texture.colorSpace=T.SRGBColorSpace;
      textures.set(name,texture);
    }
    return textures.get(name);
  }

  function materials() {
    const list=new Set();
    for(const mesh of meshes) {
      for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(material)list.add(material);
    }
    return list;
  }

  function setTexture(name) {
    const custom=name==='daheckers'||!!painters[name];
    for(const material of materials()) {
      if(!originals.has(material))originals.set(material,material.map);
      material.map=custom?textureFor(name):originals.get(material);
      material.needsUpdate=true;
    }
  }

  function setSky(color) {
    skyScene.background=COLOR.test(color)?new T.Color(color):defaultSky;
  }

  function stopSong() {
    if(!audio)return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio=null;
  }

  function playSong(id,age,loop) {
    stopSong();
    const entry=PANEL_SONGS.find(song=>song.id===id);
    if(!entry)return;
    const track=new Audio(entry.url);
    audio=track;
    track.loop=loop;
    track.volume=VOLUME;
    track.addEventListener('loadedmetadata',()=>{
      if(age>0&&Number.isFinite(track.duration)&&track.duration>0) {
        track.currentTime=loop?age%track.duration:Math.min(age,track.duration-0.1);
      }
    });
    track.play().catch(()=>{
      const retry=()=>{
        removeEventListener('pointerdown',retry);
        removeEventListener('keydown',retry);
        if(audio===track)track.play().catch(()=>{});
      };
      addEventListener('pointerdown',retry);
      addEventListener('keydown',retry);
    });
  }

  function clear() {
    hidden.clear();
    setSky('default');
    setTexture('default');
    stopSong();
  }

  function apply(data) {
    if(data.op==='invisible'&&Array.isArray(data.ids)) {
      for(const id of data.ids) {
        if(data.on===true)hidden.add(id);
        else hidden.delete(id);
      }
    } else if(data.op==='sky'&&typeof data.color==='string') {
      setSky(data.color);
    } else if(data.op==='texture'&&typeof data.name==='string') {
      setTexture(data.name);
    } else if(data.op==='song') {
      if(typeof data.song==='string')playSong(data.song,Number(data.age)||0,data.loop!==false);
      else stopSong();
    } else if(data.op==='reset') {
      clear();
    }
  }

  function sync(state) {
    clear();
    if(!state)return;
    for(const id of Array.isArray(state.hidden)?state.hidden:[])hidden.add(id);
    if(typeof state.sky==='string')setSky(state.sky);
    if(typeof state.texture==='string'&&state.texture!=='default')setTexture(state.texture);
    if(state.song&&typeof state.song.song==='string')playSong(state.song.song,Number(state.song.age)||0,state.song.loop!==false);
  }

  return {hidden,apply,sync,clear};
}
