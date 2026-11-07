import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
const origin='https://epikblox-website.justusguy421.workers.dev';
const source=(readFileSync(new URL('src/site-transport.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('src/site-bridge.js',import.meta.url),'utf8')).replace('@@ORIGIN@@',JSON.stringify(origin)).replace('@@VERSION@@','"0.4.4"');
function fixture(url=origin+'/home',signed=true,banned=false){
 const dom=new JSDOM('<html><body><main><h1>Website</h1><a id="play" href="/play/community/42/?serverId=12345678-1234-4234-9234-123456789012">Play</a><form action="/logout" method="post"><button>Log out</button></form><img src="/avatar.png"></main></body></html>',{url,runScripts:'outside-only',virtualConsole:new VirtualConsole()});
 const w=dom.window,sent=[],listeners=[];
 w.__epikSend=raw=>{const m=JSON.parse(raw);sent.push(m);queueMicrotask(()=>w.dispatchEvent(new w.MessageEvent('epik-native-reply',{data:{kind:'response',id:m.id,ok:true,value:{saved:true,started:true}}})));};
 w.fetch=async path=>({ok:!banned,status:banned?403:200,json:async()=>String(path).includes('/api/me')?banned?{banned:true}:{loggedIn:signed}:{saved:true}});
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


test('account bans clear native authentication and never launch a game',async()=>{const f=fixture(origin+'/banned',true,true);try{await settle();f.w.document.getElementById('play').click();await settle();assert(f.sent.some(m=>m.action==='session'&&m.loggedIn===false));assert(!f.sent.some(m=>m.action==='play'));}finally{f.close();}});

test('renderer reconfiguration does not duplicate sign-in or Play listeners',async()=>{const f=fixture();try{await settle();f.w.eval(source);f.w.document.getElementById('play').click();await settle();assert.equal(f.sent.filter(m=>m.action==='play').length,1);}finally{f.close();}});

test('the website can subscribe to native fullscreen changes and unsubscribe',async()=>{const f=fixture();try{const seen=[],stop=f.w.epikFullscreen.subscribe(value=>seen.push(value));f.w.dispatchEvent(new f.w.MessageEvent('epik-native-reply',{data:{kind:'fullscreen',fullscreen:true}}));stop();f.w.dispatchEvent(new f.w.MessageEvent('epik-native-reply',{data:{kind:'fullscreen',fullscreen:false}}));assert.deepEqual(seen,[true]);}finally{f.close();}});
