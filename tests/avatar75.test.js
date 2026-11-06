import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {Object3D,AnimationClip,NumberKeyframeTrack} from 'three';
import {createAvatarPreview} from '../epikblox-blank/public/avatar-mode75.js';
import {startPreviewIdle} from '../epikblox-blank/public/avatar-idle75-source.js';
import {avatarThumbnail} from '../src/avatar-thumbnail.js';
import {patchAvatarPreview75,patchCharacterClient75,handleAvatarView75} from '../src/avatar-view75.js';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const dom=new JSDOM('<button id="avatar-lock">Lock</button><div id="preview"></div>');
 const host=dom.window.document.getElementById('preview'),calls=[],views=[];
 const renderer={async createAvatarPreview(target,options){
  calls.push(options);target.append(dom.window.document.createElement('canvas'));
  const view={controls:{},animations:[],setAnimating(){},setLocked(){},resize(){},async setAppearance(p){view.profile=p;return {ok:true};},snapshot:()=> 'data:image/png;base64,updated',dispose(){view.disposed=true;}};
  views.push(view);return view;
 }};
 return {dom,host,calls,views,renderer};
}
test('avatar starts with full-body PNG and loads no 3D code until requested',async()=>{
 const f=fixture();let imports=0;
 const view=await createAvatarPreview(f.host,{loadRenderer:async()=>{imports++;return f.renderer;}});
 await view.setAppearance({username:'Bustus'});
 assert.equal(imports,0);assert.equal(f.host.dataset.previewMode,'2d');
 assert.equal(f.host.querySelector('button').textContent,'3D');
 assert.equal(f.host.querySelector('img').getAttribute('src'),'/api/avatar-image?user=Bustus&format=png');
 assert.equal(f.dom.window.document.getElementById('avatar-lock').hidden,true);view.dispose();
});
test('3D allows zoom without rotation, loops idle, and releases all work on 2D return',async()=>{
 const f=fixture();let stopped=0,started=0;
 const view=await createAvatarPreview(f.host,{loadRenderer:async()=>f.renderer,loadRoom:async()=>({attachAvatarRoom:async()=>({mode:"full-scene",dispose(){}})}),loadIdle:async()=>({startPreviewIdle(){started++;return {dispose(){stopped++;},refresh(){}};}})});
 await view.setAppearance({username:'Bustus'});const button=f.host.querySelector('button');button.click();await flush();
 assert.equal(started,1);assert.equal(button.textContent,'2D');assert.equal(f.host.querySelector('img').hidden,true);
 assert.equal(f.calls[0].autoRotate,false);assert.equal(f.views[0].controls.autoRotate,false);assert.equal(f.views[0].controls.enableZoom,true);
 await view.setAppearance({username:'Bustus',colors:{head:'#ff0000'}});button.click();await flush();
 assert.equal(stopped,1);assert.equal(f.views[0].disposed,true);assert.equal(f.views[1].disposed,true);
 assert.match(f.host.querySelector('img').src,/data:image\/png/);assert.equal(button.textContent,'3D');view.dispose();
});
test('a late 3D import cannot restart rendering after switching to 2D',async()=>{
 const f=fixture();let complete;const pending=new Promise(resolve=>complete=resolve);
 const view=await createAvatarPreview(f.host,{loadRenderer:()=>pending,loadRoom:async()=>({attachAvatarRoom:async()=>({mode:"full-scene",dispose(){}})}),loadIdle:async()=>({})});
 await view.setAppearance({username:'Bustus'});const button=f.host.querySelector('button');button.click();button.click();complete(f.renderer);await flush();
 assert.equal(f.views.length,0);assert.equal(f.host.dataset.previewMode,'2d');view.dispose();
});
test('idle mixer loops, follows a replaced package model, and restores the renderer',()=>{
 let time=0,renders=0;const original=()=>renders++,root=new Object3D();root.name='Torso';
 const clip=new AnimationClip('Idle',1,[new NumberKeyframeTrack('.position[y]',[0,.5,1],[0,.2,0])]);
 const preview={model:root,animations:[clip],renderer:{render:original},setAnimating(v){this.animating=v;}};
 const idle=startPreviewIdle(preview,{clock:()=>time});for(let i=0;i<13;i++){time+=100;preview.renderer.render();}
 assert.equal(renders,13);assert.ok(root.position.y>0);assert.equal(root.rotation.y,0);
 const next=new Object3D();preview.model=next;idle.refresh();time+=100;preview.renderer.render();assert.ok(next.position.y>0);
 idle.dispose();assert.equal(preview.renderer.render,original);assert.equal(preview.animating,false);
});
test('PNG and SVG avatar formats have distinct validators and retain full-body render settings',async()=>{
 const bytes=Buffer.from('89504e470d0a1a0a','hex');let options,count=0;
 const data={profile:{username:'PNG75'},items:[],catalog:[]};
 const render=async(_p,_i,_e,o)=>{options=o;count++;return `<svg><image href="data:image/png;base64,${bytes.toString('base64')}"/></svg>`;};
 const png=await avatarThumbnail(new Request('https://epik/api/avatar-image?format=png'),data,{},null,render);
 assert.equal(png.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await png.arrayBuffer()),bytes);assert.equal(options.headshot,false);
 const svg=await avatarThumbnail(new Request('https://epik/api/avatar-image'),data,{},null,render);assert.notEqual(svg.headers.get('etag'),png.headers.get('etag'));assert.equal(count,1);
 const head=await avatarThumbnail(new Request('https://epik/api/avatar-image?format=png',{method:'HEAD'}),data,{},null,render);assert.equal(await head.text(),'');
 const unchanged=await avatarThumbnail(new Request('https://epik/api/avatar-image?format=png',{headers:{'If-None-Match':png.headers.get('etag')}}),data,{},null,render);assert.equal(unchanged.status,304);
});
test('avatar adapter preserves the renderer, rejects unfamiliar signatures, and handles HEAD',async()=>{
 const raw=await fs.readFile(new URL('../qa/base/avatar-preview.js',import.meta.url),'utf8');
 const patched=patchAvatarPreview75(raw);assert.ok(patched.includes('setAnimating(value)'));assert.equal(patchAvatarPreview75(patched),patched);
 const {transform}=await import('esbuild');await transform(patched,{loader:'js'});
 assert.throws(()=>patchAvatarPreview75('export{}'),/signature/);
 for(const name of ['pages/character.js','new/client/pages/character.js']){
  const source=await fs.readFile(new URL('../qa/base/'+name,import.meta.url),'utf8');
  const patched=patchCharacterClient75(source);assert.ok(patched.includes('/avatar-mode75.js?v=81'));await transform(patched,{loader:'js'});
 }
 const current=await fs.readFile(new URL('../qa/native85/avatar-preview.js',import.meta.url),'utf8');const env={ASSETS:{fetch:async()=>new Response(current)}};
 const response=await handleAvatarView75(new Request('https://epik/avatar-preview.js',{method:'HEAD'}),env);assert.equal(response.headers.get('X-Epik-Avatar-View'),'86');assert.equal(await response.text(),'');
});
