import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWindowsDownload} from '../src/download.js';
const sha256='a'.repeat(64),bytes=Buffer.from('MZThis is a sample Windows executable');
function fixture({missing=false}={}){
 const calls=[],chunks=[bytes.subarray(0,7),bytes.subarray(7,19),bytes.subarray(19)];
 const parts=chunks.map((chunk,i)=>({path:`/download/releases/${sha256}/part-${String(i).padStart(3,'0')}.bin`,size:chunk.length}));
 return {calls,env:{ASSETS:{async fetch(request){
  const path=new URL(request.url).pathname;calls.push(path);
  if(path==='/download/windows.json')return Response.json({size:bytes.length,sha256,parts});
  const index=parts.findIndex(part=>part.path===path);if(missing||index<0)return new Response(null,{status:404});
  assert.equal(request.headers.has('Range'),false,'Static Assets only supports full chunks');
  return new Response(chunks[index]);
 }}}};
}
const request=(headers={},method='GET')=>new Request('https://epikblox.test/download/Epikblox.exe',{headers,method});
test('one click streams the original EXE in order with attachment headers',async()=>{
 const {env,calls}=fixture(),response=await handleWindowsDownload(request(),env);
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="Epikblox.exe"');
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);assert.equal(calls.length,4);
});
test('interrupted downloads safely restart with a full 200 when asset ranges are unsupported',async()=>{
 for(const range of ['bytes=4-23','bytes=8-','bytes=-5','bytes=999-','bytes=0-1,3-4','bad']){
  const {env}=fixture(),response=await handleWindowsDownload(request({Range:range}),env);
  assert.equal(response.status,200);assert.equal(response.headers.get('Accept-Ranges'),'none');
  assert.equal(response.headers.has('Content-Range'),false);
  assert.equal(response.headers.get('Content-Length'),String(bytes.length));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 }
});
test('HEAD reads only metadata; unsupported methods never download bytes',async()=>{
 const {env,calls}=fixture();const head=await handleWindowsDownload(request({Range:'bytes=8-'},'HEAD'),env);
 assert.equal(head.status,200);assert.equal(head.headers.get('Content-Length'),String(bytes.length));assert.equal(await head.text(),'');assert.equal(calls.length,1);
 assert.equal((await handleWindowsDownload(request({},'POST'),env)).status,405);assert.equal(calls.length,1);
});
test('changed releases ignore stale If-Range; missing assets return an error instead of a fake EXE',async()=>{
 const {env}=fixture(),response=await handleWindowsDownload(request({Range:'bytes=5-','If-Range':'"older"'}),env);
 assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 const missing=await handleWindowsDownload(request(),fixture({missing:true}).env);assert.equal(missing.status,503);assert.equal(missing.headers.has('Content-Disposition'),false);
});

test('immutable installer requests require the exact release hash',async()=>{
 const hash='a'.repeat(64),parts=[new Uint8Array([77,90,1,2])],path='/download/releases/'+hash+'/part-000.bin';
 const seen=[],env={ASSETS:{async fetch(request){const u=new URL(request.url);seen.push(u.pathname);if(u.pathname.endsWith('/windows.json'))return Response.json({size:4,sha256:hash,parts:[{path,size:4}]});return new Response(parts[0]);}}};
 let r=await handleWindowsDownload(new Request('https://example.test/download/Epikblox-'+hash+'.exe'),env);assert.equal(r.status,200);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),parts[0]);assert.equal(seen[0],'/download/releases/'+hash+'/windows.json');assert.match(r.headers.get('Cache-Control'),/immutable/);
 r=await handleWindowsDownload(new Request('https://example.test/download/Epikblox-'+'b'.repeat(64)+'.exe'),env);assert.equal(r.status,503);
});
