import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {loadAvatarGLB} from '../src/avatar-svg.js';
import {applyAvatarPackage} from '../epikblox-blank/public/avatar-package.js';
import {deathParts} from '../epikblox-blank/public/r15-breakup86.js';
import {patchPackages87} from '../src/package-renderer87.js';
import {patchAvatarPreview85} from '../src/avatar-rig-client85.js';
import {patchAvatarPreview75} from '../src/avatar-view75.js';
import {patchAvatarSurfaces86} from '../src/avatar-fixes86.js';
import {transform} from 'esbuild';
const read=p=>fs.readFile(new URL('../'+p,import.meta.url));
for(const [name,path,rig]of [['base1','src/Avatar-2008.glb','R6'],['base2','dist/assets/avatar/r15/Avatar-R15.glb','R15']])test(name+' preserves skeleton, clothing and death topology',async()=>{
 const base=await loadAvatarGLB(await read(path)),pack=name==='base2'?await loadAvatarGLB(await read('dist/assets/bodies90/base2.glb')):null,parts={};base.scene.traverse(m=>{if(m.isMesh)parts[m.name.toLowerCase().replace(/[^a-z]/g,'')]=m;});
 const skeletons=Object.values(parts).map(p=>p.skeleton);applyAvatarPackage(parts,pack?.scene);
 assert.deepEqual(Object.values(parts).map(p=>p.skeleton),skeletons);
 if(rig==='R15'){for(const p of Object.values(parts))assert.ok(p.geometry.attributes._epikclothinguv);const split=deathParts({rigType:rig,model:base.scene,parts});assert.equal(split.entries.length,15);split.dispose();}
 for(const p of Object.values(parts)){assert.ok([...p.geometry.attributes.position.array].every(Number.isFinite));assert.equal(p.geometry.attributes.skinIndex.count,p.geometry.attributes.position.count);}
});
test('preview package adapter produces valid JS and is idempotent',async()=>{
 const raw=(await read('qa/native85/avatar-preview.js')).toString(),patched=patchPackages87(patchAvatarSurfaces86(patchAvatarPreview85(patchAvatarPreview75(raw))));await transform(patched);assert.equal(patchPackages87(patched),patched);
});
import {ensureExperimentalPackages} from '../src/experimental-packages87.js';
import {memoryDB} from './helpers/memory-db.js';
import {handleCatalog} from '../src/catalog.js';
test('other accounts cannot equip base2 even if owned',async()=>{
 const db=memoryDB({creations:[{_id:'a8810002-0000-4000-8000-000000000002',kind:'package',rig:'R15'}]});
 const req=new Request('https://test/api/avatar/equip',{method:'POST',headers:{Origin:'https://test','Content-Type':'application/json'},body:JSON.stringify({itemId:'a8810002-0000-4000-8000-000000000002',equipped:true})});
 const res=await handleCatalog(req,{},async()=>({_id:'other',playerId:5,username:'Other'}),(_e,cb)=>cb(db));assert.equal(res.status,403);
});
import {JSDOM} from 'jsdom';
import {installPlayerList86} from '../epikblox-blank/public/player-list86.js';
test('player actions stay inside a narrow viewport after resizing and dispose their listener',()=>{
 const {window}=new JSDOM('<div id="root"><div id="player-list"><span class="pl-own-name">Bustus</span></div><div class="pl-popup" style="top:590px"><div class="pl-popup-title">OtherLongUsername</div></div></div>',{url:'https://epik.test'}),doc=window.document,root=doc.getElementById('root'),popup=root.querySelector('.pl-popup');
 Object.defineProperty(window,'innerHeight',{value:600,writable:true});Object.defineProperty(window,'innerWidth',{value:1024,writable:true});doc.getElementById('player-list').getBoundingClientRect=()=>({left:window.innerWidth-286});popup.getBoundingClientRect=()=>({height:160});
 const stop=installPlayerList86(root);assert.equal(popup.style.top,'432px');window.innerWidth=390;window.innerHeight=320;window.dispatchEvent(new window.Event('resize'));assert.ok(parseFloat(popup.style.left)>=8);assert.ok(parseFloat(popup.style.left)+196<=390);assert.equal(popup.style.top,'152px');stop();window.close();
});
