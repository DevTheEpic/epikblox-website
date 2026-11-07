import test from 'node:test';import assert from 'node:assert/strict';
import {currentNativeClient117,retiredClient117,newDownload117} from '../../src/client-release117.js';
test('prepared cutoff rejects old clients while keeping authorization and account APIs intact',async()=>{
 for(const ua of ['EpikbloxNative/0.2.0','EpikbloxApp/Desktop/1.290.11419','Mozilla/5.0']){const request=new Request('https://epik.example/api/multiplayer-ticket',{method:'POST',headers:{'User-Agent':ua}});assert.equal(retiredClient117(request),null);const response=retiredClient117(request,{enabled:true});assert.equal(response.status,426);assert.equal((await response.json()).code,'CLIENT_UPDATE_REQUIRED');}
 assert(currentNativeClient117('Mozilla/5.0 EpikbloxApp/Desktop/1.290.11422 EpikbloxNativeShell/0.3.0-dev.2'));
 assert(!currentNativeClient117('EpikbloxNativeShell/0.2.2'));
 for(const version of ['0.4.0','0.4.1','0.4.2','1.0.0']){
  const agent='EpikbloxApp/Desktop/1.290.11430 EpikbloxNativeRust/'+version;
  assert(currentNativeClient117(agent));
  assert.equal(retiredClient117(new Request('https://epik.example/api/multiplayer-ticket',{method:'POST',headers:{'User-Agent':agent}}),{enabled:true}),null);
 }
 assert(!currentNativeClient117('EpikbloxNativeRust/0.3.9'));
 assert(!currentNativeClient117('not-EpikbloxNativeRust/0.4.1'));
 assert.equal(retiredClient117(new Request('https://epik.example/api/me'),{enabled:true}),null);
});
test('new download links pin the verified installer without altering Play links or site design',()=>{
 const digest='a'.repeat(64),input='<a class="download-button" href="/download/Epikblox.exe">Windows</a><a href="epikblox://play?game=fencing">Play</a>';
 assert.equal(newDownload117(input,digest),'<a class="download-button" href="/download/Epikblox-'+digest+'.exe">Windows</a><a href="epikblox://play?game=fencing">Play</a>');
 assert.throws(()=>newDownload117(input,'../../bad'));
});
