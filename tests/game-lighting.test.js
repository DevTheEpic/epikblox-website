import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {transform} from 'esbuild';
import * as T from 'three';
import {JSDOM} from 'jsdom';
import {patchGameLighting,handleGameLighting} from '../src/game-lighting.js';
import {installCharacterShadows,createShadowPreference,mountShadowSetting} from '../epikblox-blank/public/global-shadows.js';

const originalModule=await fs.readFile(new URL('./fixtures/original-character-shadows.js',import.meta.url),'utf8');
const fixture=(await transform(originalModule,{minify:true,format:'esm'})).code;
const mesh=()=>{const m=new T.Mesh(new T.BoxGeometry(),new T.MeshPhongMaterial());m.castShadow=m.receiveShadow=true;return m;};

test('world and avatars keep native casting, receiving, materials, and transparent exclusions',()=>{
 const scene=new T.Scene(),character=new T.Group(),world=mesh(),body=mesh(),effect=mesh(),sun=new T.DirectionalLight();
 effect.castShadow=effect.receiveShadow=false;character.add(body,effect);scene.add(world,character,sun);
 sun.shadow.intensity=1;let renders=0;scene.onBeforeRender=()=>renders++;
 const shader=world.material.onBeforeCompile,cacheKey=world.material.customProgramCacheKey();
 const control=installCharacterShadows(scene,character,{storage:null,document:null});
 const lateBrick=mesh(),lateHat=mesh();scene.add(lateBrick);character.add(lateHat);
 for(const object of [world,body,lateBrick,lateHat]){assert.equal(object.castShadow,true);assert.equal(object.receiveShadow,true);}
 assert.equal(effect.castShadow,false);assert.equal(effect.receiveShadow,false);
 assert.equal(world.material.onBeforeCompile,shader);assert.equal(world.material.customProgramCacheKey(),cacheKey);
 assert.equal(sun.shadow.intensity,.7);
 const lateLight=new T.DirectionalLight();scene.add(lateLight);assert.equal(lateLight.shadow.intensity,.7);
 const renderer={shadowMap:{enabled:true,needsUpdate:false}},version=world.material.version;
 scene.onBeforeRender(renderer);assert.equal(renders,1);assert.equal(world.material.version,version);
 control.preference.set(false);scene.onBeforeRender(renderer);assert.equal(renderer.shadowMap.enabled,false);assert.ok(renderer.shadowMap.needsUpdate);assert.equal(world.material.version,version+1);
 scene.onBeforeRender(renderer);assert.equal(world.material.version,version+1);
 control.preference.set(true);scene.onBeforeRender(renderer);assert.equal(renderer.shadowMap.enabled,true);assert.equal(world.material.version,version+2);
});

test('global shadow preference defaults on and survives reload, invalid data, and disabled storage',()=>{
 const saved=new Map(),storage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
 const preference=createShadowPreference(storage);assert.equal(preference.enabled,true);
 preference.set(false);assert.equal(createShadowPreference(storage).enabled,false);
 preference.set(true);assert.equal(createShadowPreference(storage).enabled,true);
 saved.set('epikblox.globalShadows','invalid');assert.equal(createShadowPreference(storage).enabled,true);
 const blocked=createShadowPreference({getItem(){throw Error();},setItem(){throw Error();}});blocked.set(false);assert.equal(blocked.enabled,false);
});

test('settings control appears once, persists changes and remounts after menu navigation',async()=>{
 const {window}=new JSDOM('<body><div id="classic-menu-dialog" data-page="main"></div></body>'),doc=window.document,preference=createShadowPreference(null);
 const stop=mountShadowSetting(doc,preference),dialog=doc.getElementById('classic-menu-dialog');
 const render=async()=>{dialog.dataset.page='settings';dialog.innerHTML='<div class="menu-quality"><input id="classic-graphics"></div>';await new Promise(resolve=>window.setTimeout(resolve,0));};
 await render();let select=doc.getElementById('classic-global-shadows');assert.ok(select);assert.equal(select.value,'true');
 select.value='false';select.dispatchEvent(new window.Event('change'));assert.equal(preference.enabled,false);
 await render();select=doc.getElementById('classic-global-shadows');assert.equal(select.value,'false');assert.equal(doc.querySelectorAll('#classic-global-shadows').length,1);
 stop();window.close();
});

test('bundle patch replaces only the shadow installer and leaves unrelated code byte-for-byte intact',async()=>{
 const source='const preserveBefore="untouched";'+fixture+'const preserveAfter="untouched";';
 const result=patchGameLighting(source);
 assert.ok(result.patched);assert.ok(result.source.includes('const preserveBefore="untouched";'));assert.ok(result.source.endsWith('const preserveAfter="untouched";'));
 assert.ok(!result.source.includes('getShadowMask'));assert.ok(!result.source.includes('epik-black-character-shadow'));
 assert.match(result.source,/return __epikGlobalShadows66\(/);await transform(result.source,{format:'esm'});
 assert.equal(patchGameLighting(result.source).source,result.source);
 assert.throws(()=>patchGameLighting('unrecognized game'),/mismatch/);
 assert.throws(()=>patchGameLighting(fixture+fixture),/mismatch/);
 assert.throws(()=>patchGameLighting(fixture.replace('worldShadowReceiver','differentBehavior')),/mismatch/);
});

test('asset handler caches transformation, supports conditional requests and exposes bounded validation',async()=>{
 let reads=0;const env={ASSETS:{fetch:async()=>{reads++;return new Response(fixture);}}};
 const response=await handleGameLighting(new Request('https://game.test/game.js?v=66'),env);
 assert.equal(response.status,200);assert.equal(response.headers.get('x-epik-lighting'),'66');assert.match(await response.text(),/__epikGlobalShadows66/);
 const conditional=await handleGameLighting(new Request('https://game.test/game.js',{headers:{'if-none-match':response.headers.get('etag')}}),env);
 assert.equal(conditional.status,304);assert.equal(reads,1);
 const status=await handleGameLighting(new Request('https://game.test/api/client-lighting'),env);assert.equal((await status.json()).ready,true);assert.equal(reads,1);
 assert.equal(await handleGameLighting(new Request('https://game.test/api/me'),env),null);
});

test('unknown future bundles remain intact rather than serving partially patched code',async()=>{
 const env={ASSETS:{fetch:async()=>new Response('const newerGame=true;')}};
 const response=await handleGameLighting(new Request('https://game.test/game.js'),env);assert.equal(await response.text(),'const newerGame=true;');
 const status=await handleGameLighting(new Request('https://game.test/api/client-lighting'),env);assert.equal(status.status,503);assert.equal((await status.json()).ready,false);
});
