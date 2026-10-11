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
  let chunk=chunks[index],status=200;const range=request.headers.get('Range');
  if(range){const [,start,end]=/^bytes=(\d+)-(\d+)$/.exec(range);chunk=chunk.subarray(Number(start),Number(end)+1);status=206;}
  return new Response(chunk,{status});
 }}}};
}
const request=(headers={},method='GET')=>new Request('https://epikblox.test/download/Epikblox.exe',{headers,method});
test('one click streams the original EXE in order with attachment headers',async()=>{
 const {env,calls}=fixture(),response=await handleWindowsDownload(request(),env);
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="Epikblox.exe"');
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);assert.equal(calls.length,4);
});
test('resumes across asset boundaries and handles suffix ranges',async()=>{
 for(const [range,expected]of [['bytes=4-23',bytes.subarray(4,24)],['bytes=8-',bytes.subarray(8)],['bytes=-5',bytes.subarray(-5)]]){
  const {env}=fixture(),response=await handleWindowsDownload(request({Range:range}),env);
  assert.equal(response.status,206);assert.deepEqual(Buffer.from(await response.arrayBuffer()),expected);
 }
});
test('HEAD reads only metadata; invalid ranges and methods never download bytes',async()=>{
 const {env,calls}=fixture();const head=await handleWindowsDownload(request({},'HEAD'),env);
 assert.equal(head.headers.get('Content-Length'),String(bytes.length));assert.equal(await head.text(),'');assert.equal(calls.length,1);
 for(const range of ['bytes=999-','bytes=9-3','bytes=-0','bytes=0-1,3-4','bad'])assert.equal((await handleWindowsDownload(request({Range:range}),env)).status,416);
 assert.equal((await handleWindowsDownload(request({},'POST'),env)).status,405);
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
