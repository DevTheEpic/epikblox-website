import test from 'node:test';import assert from 'node:assert/strict';import{createHash,webcrypto}from'node:crypto';
import{handleBundleDownload,handleInstallerDownload}from'../src/bundle-download.js';import{fetchBundle}from'../epikblox-blank/public/download/bundle-download.js';
const data=Buffer.from('PK\x03\x04verified fixture ZIP bytes'),sha=createHash('sha256').update(data).digest('hex'),pieces=[data.subarray(0,10),data.subarray(10)],manifest={filename:'Epikblox.zip',size:data.length,sha256:sha,parts:pieces.map((b,i)=>({path:`/download/bundles/${sha}/part-${String(i).padStart(3,'0')}.bin`,size:b.length,sha256:createHash('sha256').update(b).digest('hex')}))};
const fixture=(bad=false)=>async input=>{const path=typeof input==='string'?input:new URL(input.url).pathname;if(path==='/download/bundle.json')return Response.json(manifest);const i=manifest.parts.findIndex(p=>p.path===path);return new Response(bad?Buffer.alloc(pieces[i].length):pieces[i]);};
test('ZIP fallback streams the ordered bytes with a stable filename',async()=>{const response=await handleBundleDownload(new Request('https://epik.test/download/Epikblox.zip'),{ASSETS:{fetch:fixture()}});assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="Epikblox.zip"');assert.deepEqual(Buffer.from(await response.arrayBuffer()),data);});
test('browser creates one verified ZIP directly from static assets',async()=>{const progress=[];const blob=await fetchBundle(fixture(),webcrypto,n=>progress.push(n));assert.deepEqual(Buffer.from(await blob.arrayBuffer()),data);assert.equal(progress.at(-1),100);});
test('browser rejects corrupted ZIP chunks',async()=>{await assert.rejects(()=>fetchBundle(fixture(true),webcrypto),/verification failed/);});

test('public Epikblox Windows link downloads the named ZIP and preserves the legacy manifest',async()=>{
 const response=await handleBundleDownload(new Request('https://epik.test/download/Epikblox%20Windows.zip',{method:'HEAD'}),{ASSETS:{fetch:fixture()}});
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="Epikblox Windows.zip"');
 assert.equal(response.headers.get('Content-Length'),String(data.length));
});

test('the public Windows release keeps its filename through every download link',async()=>{
 const serve=async input=>{const url=typeof input==='string'?input:new URL(input.url).pathname;
  return url==='/download/bundle.json'?Response.json({...manifest,filename:'Epikblox64.zip',windowsBuild:2026110901}):fixture()(input);};
 for(const name of ['Epikblox64.zip','Epikblox.zip','Epikblox%20Windows.zip']){
  const response=await handleBundleDownload(new Request('https://epik.test/download/'+name),{ASSETS:{fetch:serve}});
  assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="Epikblox64.zip"');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),data);
 }
 assert.deepEqual(Buffer.from(await(await fetchBundle(serve,webcrypto)).arrayBuffer()),data);
});

test('Windows installer download verifies the pinned executable and retains ZIP metadata for old apps',async()=>{
 const bytes=Buffer.from('MZ installer fixture'),digest=createHash('sha256').update(bytes).digest('hex');
 const installer={filename:'einstall.exe',path:'/download/installers/'+digest+'/einstall.exe',size:bytes.length,sha256:digest};
 const url='https://epik.test/download/einstall.exe';
 async function get(method='GET',meta=installer,payload=bytes){
  const fetch=async req=>new URL(req.url).pathname==='/download/bundle.json'
   ?Response.json({...manifest,windowsInstaller:meta})
   :new URL(req.url).pathname===installer.path?new Response(payload):new Response(null,{status:404});
  return handleInstallerDownload(new Request(url,{method}),{ASSETS:{fetch}});
 }
 const res=await get();
 assert.equal(res.status,200);
 assert.equal(res.headers.get('Content-Disposition'),'attachment; filename="einstall.exe"');
 assert.equal(res.headers.get('X-Content-Type-Options'),'nosniff');
 assert.equal(res.headers.get('Content-Type'),'application/octet-stream');
 assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes);
 const head=await get('HEAD');assert.equal(head.headers.get('ETag'),'"'+digest+'"');assert.equal(head.body,null);
 assert.equal((await get('GET',installer,Buffer.alloc(bytes.length))).status,503);
 assert.equal((await get('GET',{...installer,path:'https://example.test/einstall.exe'})).status,503);
 assert.equal((await get('GET',null)).status,503);
 assert.equal((await get('POST')).status,405);
});
