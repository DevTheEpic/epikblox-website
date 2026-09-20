import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {MessageChannel} from 'node:worker_threads';
import {handlePortableBridge} from './portable-bridge.js';

test('bridge has a nonce policy, no cookie credentials, and only accepts a parent-owned channel',async()=>{
 const response=handlePortableBridge(new Request('https://epikblox.test/api/portable-bridge'));
 const html=await response.text();
 assert.match(response.headers.get('Content-Security-Policy'),/default-src 'none'; script-src 'nonce-/);
 assert.match(response.headers.get('Content-Security-Policy'),/connect-src https:\/\/epikblox.test;/);
 assert.equal(response.headers.get('Set-Cookie'),null);
 let connect,calls=0,seen;
 const parent={},self={},channel=new MessageChannel(),foreign=new MessageChannel();
 vm.runInNewContext(html.match(/<script nonce="[^"]+">([\s\S]+)<\/script>/)[1],{
   parent,self,addEventListener:(_,handler)=>connect=handler,AbortController,setTimeout,clearTimeout,
   fetch:async(url,options)=>{calls++;seen={url,options};return Response.json({status:200,headers:{},body:'{}'});}
 });
 const next=()=>new Promise(resolve=>channel.port2.once('message',resolve));
 try{
   connect({source:{},data:{type:'epik-account-connect-v2'},ports:[foreign.port1]});
   const ready=next();connect({source:parent,data:{type:'epik-account-connect-v2'},ports:[channel.port1]});
   assert.equal((await ready).type,'ready');
   let result=next();channel.port2.postMessage({type:'request',id:1,input:{path:'/api/me'},token:'x'.repeat(43)});
   assert.equal((await result).status,200);assert.equal(calls,1);
   assert.equal(seen.url,'https://epikblox.test/api/portable');assert.equal(seen.options.credentials,'omit');
   assert.equal(seen.options.headers.Authorization,'Bearer '+'x'.repeat(43));
   result=next();channel.port2.postMessage({type:'request',id:2,input:{path:'/api/me'},token:'invalid'});
   assert.match((await result).error,/Invalid account session/);assert.equal(calls,1);
 }finally{channel.port1.close();channel.port2.close();foreign.port1.close();foreign.port2.close();}
});

test('bridge rejects writes and generates a fresh script nonce',()=>{
 const make=()=>handlePortableBridge(new Request('https://epikblox.test/api/portable-bridge'));
 assert.notEqual(make().headers.get('Content-Security-Policy'),make().headers.get('Content-Security-Policy'));
 assert.equal(handlePortableBridge(new Request('https://epikblox.test/api/portable-bridge',{method:'POST'})).status,405);
});
