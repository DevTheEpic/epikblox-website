import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {EPIKCOLA_SLOT,COLA_DRINK_SECONDS} from './epikcola-config.js';
import {createColaHolder,poseCola} from './epikcola-grip.js?v=3';

export function createEpikCola({listener}){
  let template=null,open=null,drink=null,destroyed=false;
  const states=new Map();
  function disposeModel(model){const geometries=new Set(),materials=new Set(),textures=new Set();model?.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);for(const m of [].concat(o.material)){materials.add(m);if(m.map)textures.add(m.map);}}});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();}
  const ready=new GLTFLoader().loadAsync('/assets/epikcola/epikcola.glb?v=2').then(model=>{
    if(destroyed){disposeModel(model.scene);return;}
    template=model.scene;
    template.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.userData.gameTool=true;}});
  }).catch(error=>console.warn('EpikCola model could not load:',error));
  for(const [name,url] of [['open','/assets/epikcola/open.ogg'],['drink','/assets/epikcola/drink.ogg']]){
    new T.AudioLoader().loadAsync(url).then(buffer=>{if(!destroyed){if(name==='open')open=buffer;else drink=buffer;}}).catch(error=>console.warn('EpikCola sound could not load:',error));
  }
  function sound(holder,data){
    if(!data)return null;
    const audio=new T.PositionalAudio(listener);
    audio.setBuffer(data).setVolume(.5).setRefDistance(8).setMaxDistance(60).setRolloffFactor(1.5);
    holder.add(audio);return audio;
  }
  function play(audio,age=0){
    if(!audio||age>=audio.buffer.duration||listener.context.state!=='running')return;
    if(audio.isPlaying)audio.stop();
    audio.offset=Math.max(0,age);audio.play();
  }
  function remove(actor){
    const state=states.get(actor);if(!state)return;
    for(const audio of [state.open,state.drink])if(audio){if(audio.isPlaying)audio.stop();audio.disconnect();audio.gain.disconnect();}
    state.holder.removeFromParent();states.delete(actor);
  }
  function clear(){for(const actor of [...states.keys()])remove(actor);}
  return {
    ready,
    sync(actor,data){
      if(destroyed||!template||data.dead||data.accountPaused||data.equipped!==EPIKCOLA_SLOT||!data.epikColaAllowed){remove(actor);return;}
      let state=states.get(actor);
      if(!state){
        const holder=createColaHolder(actor,template);if(!holder)return;
        state={holder,open:sound(holder,open),drink:sound(holder,drink),n:null,until:0};
        states.set(actor,state);play(state.open);
      }
      const hadDrink=!!state.drink;
      if(!state.open&&open){state.open=sound(state.holder,open);play(state.open);}
      if(!state.drink&&drink)state.drink=sound(state.holder,drink);
      if(data.epikCola){
        const age=Math.max(0,data.epikCola.age||0);
        if(state.n!==data.epikCola.n||!hadDrink&&state.drink){state.n=data.epikCola.n;play(state.drink,age);}
        state.until=performance.now()+Math.max(0,COLA_DRINK_SECONDS-age)*1000;
      }else state.until=0;
      poseCola(state.holder,state.until>performance.now());
    },
    update(){const now=performance.now();for(const state of states.values())poseCola(state.holder,state.until>now);},
    remove,clear,
    destroy(){destroyed=true;clear();disposeModel(template);template=null;open=drink=null;}
  };
}
