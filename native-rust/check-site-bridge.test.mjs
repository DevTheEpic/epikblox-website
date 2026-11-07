import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
const origin='https://epikblox-website.justusguy421.workers.dev';
const source=readFileSync(new URL('src/site-bridge.js',import.meta.url),'utf8').replace('@@ORIGIN@@',JSON.stringify(origin)).replace('@@VERSION@@','"0.4.4"');
function fixture(url=origin+'/home',signed=true){
 const dom=new JSDOM('<html><body><main><h1>Website</h1><a id="play" href="/play/community/42/?serverId=12345678-1234-4234-9234-123456789012">Play</a><form action="/logout" method="post"><button>Log out</button></form><img src="/avatar.png"></main></body></html>',{url,runScripts:'outside-only',virtualConsole:new VirtualConsole()});
 const w=dom.window,sent=[],listeners=[];
 w.epikNativeTransport={addEventListener:(_name,fn)=>listeners.push(fn),postMessage:m=>{sent.push(m);queueMicrotask(()=>listeners.forEach(fn=>fn({data:{kind:'response',id:m.id,ok:true,value:{saved:true,started:true}}})));}};
 w.fetch=async path=>({ok:true,json:async()=>String(path).includes('/api/me')?{loggedIn:signed}:{saved:true}});
 w.eval(source);return {w,sent,close:()=>w.close()};
}
const settle=()=>new Promise(r=>setTimeout(r,30));
test('website Play links use the host with their game and server identity and no account secret',async()=>{
 const f=fixture();try{await settle();f.w.document.getElementById('play').click();await settle();const launch=f.sent.find(m=>m.action==='play');assert.equal(launch.url,origin+'/play/community/42/?serverId=12345678-1234-4234-9234-123456789012');assert.equal('cookie' in launch,false);assert.equal('token' in launch,false);assert.equal(f.w.epikNativePlayer.version,'0.4.4');}finally{f.close();}
});
test('external origins receive no player API; normal website pages are not replaced',async()=>{
 const f=fixture('https://outside.test/');try{await settle();assert.equal(f.w.epikNativePlayer,undefined);assert.equal(f.sent.length,0);assert.equal(f.w.document.querySelector('h1').textContent,'Website');}finally{f.close();}
});
test('logout is sent to the native host and images cannot be dragged',async()=>{
 const f=fixture();try{await settle();const form=f.w.document.querySelector('form');const event=new f.w.Event('submit',{bubbles:true,cancelable:true});assert.equal(form.dispatchEvent(event),false);assert(f.sent.some(m=>m.action==='logout'));assert.equal(f.w.document.querySelector('img').dispatchEvent(new f.w.Event('dragstart',{bubbles:true,cancelable:true})),false);await settle();}finally{f.close();}
});

