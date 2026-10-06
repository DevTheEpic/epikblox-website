import test from 'node:test';
import assert from 'node:assert/strict';
import {createOutfitSync} from '../epikblox-blank/public/outfit-sync.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));

test('remote outfit changes and removals apply, while repeated multiplayer packets reuse assets',async()=>{
  const outfits=[],sync=createOutfitSync(async ids=>outfits.push(ids));
  await sync.update(['cone','uploaded-hat']);
  for(let i=0;i<60;i++)await sync.update(['uploaded-hat','cone','cone']);
  assert.equal(outfits.length,1);
  await sync.update(['2026-epikblox-visor']);await sync.update([]);
  assert.deepEqual(outfits,[['cone','uploaded-hat'],['2026-epikblox-visor'],[]]);
  sync.dispose();
});

test('an accessory loading late cannot overwrite a newer outfit',async()=>{
  let release;const first=new Promise(resolve=>{release=resolve;}),outfits=[];
  const sync=createOutfitSync(async ids=>{if(ids[0]==='old')await first;outfits.push(ids);});
  const pending=sync.update(['old']);sync.update(['intermediate']);sync.update(['new']);release();await pending;
  assert.deepEqual(outfits,[['old'],['new']]);sync.dispose();
});

test('temporary asset failures retry, but successful outfits stop requesting',async()=>{
  let calls=0;const sync=createOutfitSync(async()=>++calls>1,{retryDelays:[0,0]});
  await sync.update(['cone']);await tick();await tick();assert.equal(calls,2);
  for(let i=0;i<60;i++)sync.update(['cone']);await tick();assert.equal(calls,2);sync.dispose();
});

test('missing accessories have bounded retries and leaving cancels them',async()=>{
  let calls=0;const sync=createOutfitSync(async()=>{calls++;return false;},{retryDelays:[0,0]});
  await sync.update(['deleted-hat']);for(let i=0;i<5;i++)await tick();assert.equal(calls,3);
  sync.dispose();
  let disposedCalls=0;const leaving=createOutfitSync(async()=>{disposedCalls++;return false;},{retryDelays:[0]});
  await leaving.update(['cone']);leaving.dispose();await tick();assert.equal(disposedCalls,1);
  leaving.update(['other']);await tick();assert.equal(disposedCalls,1);
});

test('a changed outfit during promise settlement is still applied',async()=>{
  const outfits=[];let sync;
  sync=createOutfitSync(async ids=>{
    outfits.push(ids);
    if(ids[0]==='first')queueMicrotask(()=>queueMicrotask(()=>sync.update(['latest'])));
  });
  await sync.update(['first']);await tick();assert.deepEqual(outfits,[['first'],['latest']]);sync.dispose();
});
