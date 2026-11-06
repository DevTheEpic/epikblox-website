import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {fallbackGameOwner} from '../epikblox-blank/public/game-owner76.js';
import {gameOwners} from '../src/game-owners75.js';
import {memoryDB} from './helpers/memory-db.js';
import {patchSwimming75} from '../src/game-swimming75.js';
import {patchGameClient72} from '../src/game-client-72.js';
import {patchGameClient73} from '../src/game-client-73.js';
import {patchGameLighting} from '../src/game-lighting.js';
import {patchGamePhysics} from '../src/game-physics.js';
test('owner display resolves current usernames, falls back to Bustus, and never changes ownership',async()=>{
 const db=memoryDB({users:[{_id:'b',playerId:4,username:'Bustus',usernameKey:'bustus'},{_id:'o',playerId:8,username:'Builder',usernameKey:'builder'}]});
 db.failWrite=()=>{throw Error('No writes permitted');};
 const games=[{owner:8,creator:'placeholder'},{owner:99,creator:'placeholder'},{creator:'placeholder'}];
 const result=await gameOwners(db,games);assert.deepEqual(result.map(g=>g.creator),['Builder','Bustus','Bustus']);assert.equal(games[1].owner,99);
 const noFallback=await gameOwners(memoryDB({users:[]}),[{owner:99}]);assert.equal(noFallback[0].creator,'Bustus');assert.equal(noFallback[0].owner,null);
});
test('loading screen shows Bustus or supplied owner and the accessible X retains cancel destination',async()=>{
 const code=(await fs.readFile(new URL('../epikblox-blank/public/game-loading-2017.js',import.meta.url),'utf8')).replace(/^import[^\n]+\n/gm,'');
 for(const owner of ['', 'Builder']){
  const dom=new JSDOM(`<body data-creator="${owner}" ${owner?'data-community="9"':''}><div id="classic-loading-panel"></div><a id="classic-loading-exit" href="/games">Cancel</a>`,{runScripts:'outside-only'});
  Object.assign(dom.window,{gameById:()=>({name:'Crossroads'}),fallbackGameOwner,resolveGameOwner:async(_id,owner)=>owner});dom.window.eval(code);const doc=dom.window.document;
  assert.equal(doc.querySelector('.loading-place-byline').textContent,'By '+(owner||'Bustus'));
  const exit=doc.getElementById('classic-loading-exit');assert.equal(exit.textContent,'×');assert.equal(exit.getAttribute('href'),'/games');assert.equal(exit.getAttribute('aria-label'),'Cancel joining game');
  dom.window.close();
 }
});
test('R6 swim adapter composes with all current adapters and removes only procedural swimming overlay',async()=>{
 const raw=await fs.readFile(new URL('../qa/base/game.js',import.meta.url),'utf8');
 const prior=patchGameClient73(patchGameClient72(patchGamePhysics(patchGameLighting(raw).source).source).source).source;
 const out=patchSwimming75(prior);assert.equal(out.swimmingReady,true);assert.equal(patchSwimming75(out.source).source,out.source);
 assert.equal((out.source.match(/swimming\?\([\w$]+\.speed>0\?"Walk":"Idle"\)/g)||[]).length,2);
 assert.equal((out.source.match(/swimMotion\.update\([\w$]+,false,/g)||[]).length,2);
 assert.equal(out.source.includes('__epikPhysics71'),true);assert.equal(out.source.includes('__epikMotion72'),true);
 const {transform}=await import('esbuild');await transform(out.source,{loader:'js'});
 assert.throws(()=>patchSwimming75('unknown'),/signature/);
});
