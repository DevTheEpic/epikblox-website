import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {createBustusOverride} from '../epikblox-blank/public/bustus-override.js';
import {materialIds,canChooseMaterial,materialFor} from '../epikblox-blank/public/avatar-materials.js';
import {materialFor as serverMaterialFor} from '../multiplayer-server/avatar-materials.js';
import {renderAvatarSVG} from '../src/avatar-svg.js';

const colors={head:'#f5cd30',torso:'#0d69ac',leftarm:'#ff0000',rightarm:'#00ff00',leftleg:'#0000ff',rightleg:'#ffffff'};

test('Kaynem12 can select every material on both client and server without enabling other accounts',()=>{
 for(const name of ['Kaynem12',' kaynem12 ','KAYNEM12']){
  assert.equal(canChooseMaterial(name),true);
  for(const id of materialIds){assert.equal(materialFor(name,id),id);assert.equal(serverMaterialFor(name,id),id);}
 }
 for(const name of ['Example','Kaynem123','xkaynem12',undefined]){
  assert.equal(canChooseMaterial(name),false);assert.equal(materialFor(name,'wood'),'normal');
 }
 assert.equal(materialFor('kaynem12','unknown'),'normal');
});

test('changing materials preserves all six body colors, neutralizes diffuse tint, and restores originals',async t=>{
 const previous={document:globalThis.document,createImageBitmap:globalThis.createImageBitmap},draws=[];
 t.after(()=>Object.assign(globalThis,previous));
 globalThis.document={createElement:()=>({getContext:()=>({filter:'none',drawImage(bitmap){draws.push({url:bitmap.url,filter:this.filter});}})})};
 globalThis.createImageBitmap=async blob=>({width:2,height:2,url:await blob.text(),close(){}});
 t.mock.method(globalThis,'fetch',async url=>new Response(url));
 t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture({width:650,height:650}));
 const root=new T.Group(),parts={},originals={};
 for(const [name,color] of Object.entries(colors)){
  const part=new T.Mesh(new T.BoxGeometry(1,2,1),new T.MeshPhongMaterial({color}));
  root.add(part);parts[name]=part;originals[name]=part.material;
 }
 const override=await createBustusOverride();
 await override.apply(root,parts,'OrdinaryPlayer','concrete');
 assert.equal(draws.length,0,'Normal avatars must not load material textures');
 for(const id of materialIds){
  await override.apply(root,parts,'Kaynem12',id);
  for(const [name,color] of Object.entries(colors)){
   assert.equal('#'+parts[name].material.color.getHexString(),color,id+': '+name);
   if(id==='normal'){assert.equal(parts[name].material,originals[name]);assert.equal(parts[name].material.normalMap,null);}else assert.equal(parts[name].material.name,'Classic2013:'+id);
  }
 }
 for(const draw of draws)assert.equal(draw.filter,draw.url.endsWith('-diffuse.png')||draw.url.endsWith('/sandTop.png')?'grayscale(1)':'none');
 override.restore(root);
 for(const name of Object.keys(colors))assert.equal(parts[name].material,originals[name]);
 parts.head.material.color.set('#ff00ff');
 await override.apply(root,parts,'Kaynem12','wood');
 assert.equal(parts.head.material.color.getHexString(),'ff00ff');
 override.restore(root);
});

test('server avatar images tint the same texture separately for each selected body color',async()=>{
 const env={ASSETS:{fetch:async request=>{
  const path=new URL(request.url).pathname;
  return new Response(await readFile(new URL(path.startsWith('/src/')?'..'+path:'../epikblox-blank/public'+path,import.meta.url)));
 }}};
 const svg=await renderAvatarSVG({username:'Kaynem12',material:'wood',bodyColors:colors},[],env);
 assert.equal((svg.match(/<image id="classic-material"/g)||[]).length,1);
 for(const [name,color] of Object.entries(colors)){
  const filter=svg.match(new RegExp('<filter id="classic-tint-'+name+'"[\\s\\S]*?</filter>'))?.[0];
  assert.ok(filter,name);assert.match(filter,/<feColorMatrix type="saturate" values="0"/);
  for(const [i,channel] of ['R','G','B'].entries())assert.ok(filter.includes('<feFunc'+channel+' type="linear" slope="'+parseInt(color.slice(1+i*2,3+i*2),16)/255+'"'));
  assert.ok(svg.includes('filter="url(#classic-tint-'+name+')"'));
 }
 const ordinary=await renderAvatarSVG({username:'Example',material:'wood',bodyColors:colors},[],env);
 assert.doesNotMatch(ordinary,/classic-material/);
});
