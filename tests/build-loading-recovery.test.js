import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {reliableJSON} from '../epikblox-blank/public/reliable-json.js';
import {createBuildLoading} from '../epikblox-blank/public/build/loading.js';
import {renderBuildPage} from '../src/build-page.js';
test('Build reads recover from proxy HTML and transient errors, but never retry a write or denied access',async()=>{
 let calls=0;const data=await reliableJSON('/world',{}, {wait:async()=>{},fetcher:async()=>++calls===1?new Response('<!doctype html>',{headers:{'Content-Type':'text/html'}}):calls===2?new Response('{}',{status:503}):Response.json({world:{parts:[]}})});
 assert.equal(calls,3);assert.deepEqual(data,{world:{parts:[]}});
 for(const options of [{method:'POST'},{}]){calls=0;await assert.rejects(reliableJSON('/world',options,{wait:async()=>{},fetcher:async()=>{calls++;return Response.json({error:'No access'},{status:options.method?503:403});}}),/No access/);assert.equal(calls,1);}
});
test('Build waits for both editor and connection; failed initialization exposes a working retry',()=>{
 for(const order of [['ready','built'],['built','ready']]){
  const dom=new JSDOM(renderBuildPage()),page=dom.window.document;let reloads=0;const loading=createBuildLoading({document:page,reload:()=>reloads++});
  try{loading[order[0]]();assert.equal(page.getElementById('build-loading').hidden,false);loading[order[1]]();assert.equal(page.getElementById('build-loading').hidden,true);
   loading.stage('Reconnecting');assert.equal(page.getElementById('build-loading').hidden,false);loading.fail('Network failed');loading.ready();assert.equal(loading.state,'error');assert.equal(page.getElementById('build-loading').hidden,false);
   page.querySelector('#build-loading button').click();assert.equal(reloads,1);assert.equal(page.getElementById('reset-player'),null);
  }finally{loading.dispose();dom.window.close();}
 }
});
