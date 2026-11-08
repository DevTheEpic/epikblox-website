import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
const origin='https://epikblox-website.onrender.com',publicOrigin='https://epikblox-website.justusguy421.workers.dev';
const version=/^version\s*=\s*"([^"]+)"/m.exec(readFileSync(new URL('Cargo.toml',import.meta.url),'utf8'))[1];
const source=(readFileSync(new URL('src/site-transport.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('src/site-bridge.js',import.meta.url),'utf8')).replace('@@ORIGIN@@',JSON.stringify(origin)).replace('@@PUBLIC_ORIGIN@@',JSON.stringify(publicOrigin)).replace('@@VERSION@@',JSON.stringify(version));
function fixture(url=origin+'/home',signed=true,banned=false,initialBackend=null){
 const dom=new JSDOM('<html><body><main><h1>Website</h1><a id="play" href="/play/community/42/?serverId=12345678-1234-4234-9234-123456789012">Play</a><form action="/logout" method="post"><button>Log out</button></form><img src="/avatar.png"></main></body></html>',{url,runScripts:'outside-only',virtualConsole:new VirtualConsole()});
 const w=dom.window,sent=[],requests=[],navigations=[],intervals=new Map();let address=new URL(url),clock=Date.now(),nextInterval=0;
 const location={get origin(){return address.origin},get href(){return address.href},get pathname(){return address.pathname},assign(value){navigations.push({kind:'assign',url:value});address=new URL(value,address)},replace(value){navigations.push({kind:'replace',url:value});address=new URL(value,address)}};
 w.Request=Request;w.Response=Response;w.Headers=Headers;Object.defineProperty(w.document,'hidden',{value:false,configurable:true});w.Date.now=()=>clock;
 w.setInterval=(fn,ms)=>{const id=++nextInterval;intervals.set(id,{fn,ms});return id;};w.clearInterval=id=>intervals.delete(id);
 w.__epikSend=raw=>{const m=JSON.parse(raw);sent.push(m);queueMicrotask(()=>w.dispatchEvent(new w.MessageEvent('epik-native-reply',{data:{kind:'response',id:m.id,ok:true,value:{saved:true,started:true}}})));};
 let backend=initialBackend||(async path=>new Response(JSON.stringify(String(path).includes('/api/me')?banned?{banned:true}:{loggedIn:signed}:{saved:true}),{status:banned?403:200,headers:{'Content-Type':'application/json'}}));
 w.fetch=(...args)=>{requests.push(args[0]);return backend(...args);};
 const inject=()=>w.Function('location',source)(location);inject();
 return {w,sent,requests,navigations,intervals,inject,location,setSigned:value=>{signed=value},setBackend:value=>{backend=value},tick:async()=>{clock+=60000;for(const {fn}of intervals.values())fn();await settle();},close:()=>w.close()};
}
const settle=()=>new Promise(r=>setTimeout(r,30));
test('website Play links use the host with their game and server identity and no account secret',async()=>{
 const f=fixture();try{await settle();f.w.document.getElementById('play').click();await settle();const launch=f.sent.find(m=>m.action==='play');assert.equal(launch.url,origin+'/play/community/42/?serverId=12345678-1234-4234-9234-123456789012');assert.equal('cookie' in launch,false);assert.equal('token' in launch,false);assert.equal(f.w.epikNativePlayer.version,version);}finally{f.close();}
});
test('external origins receive no player API; normal website pages are not replaced',async()=>{
 const f=fixture('https://outside.test/');try{await settle();assert.equal(f.w.epikNativePlayer,undefined);assert.equal(f.sent.length,0);assert.equal(f.w.document.querySelector('h1').textContent,'Website');}finally{f.close();}
});
test('logout is sent to the native host and images cannot be dragged',async()=>{
 const f=fixture();try{await settle();const form=f.w.document.querySelector('form');const event=new f.w.Event('submit',{bubbles:true,cancelable:true});assert.equal(form.dispatchEvent(event),false);assert(f.sent.some(m=>m.action==='logout'));assert.equal(f.w.document.querySelector('img').dispatchEvent(new f.w.Event('dragstart',{bubbles:true,cancelable:true})),false);await settle();}finally{f.close();}
});


test('account bans clear native authentication and never launch a game',async()=>{const f=fixture(origin+'/banned',true,true);try{await settle();f.w.document.getElementById('play').click();await settle();assert(f.sent.some(m=>m.action==='session'&&m.loggedIn===false));assert(!f.sent.some(m=>m.action==='play'));}finally{f.close();}});

test('renderer reconfiguration does not duplicate sign-in or Play listeners',async()=>{const f=fixture();try{await settle();f.inject();f.w.document.getElementById('play').click();await settle();assert.equal(f.sent.filter(m=>m.action==='play').length,1);}finally{f.close();}});

test('the website can subscribe to native fullscreen changes and unsubscribe',async()=>{const f=fixture();try{const seen=[],stop=f.w.epikFullscreen.subscribe(value=>seen.push(value));f.w.dispatchEvent(new f.w.MessageEvent('epik-native-reply',{data:{kind:'fullscreen',fullscreen:true}}));stop();f.w.dispatchEvent(new f.w.MessageEvent('epik-native-reply',{data:{kind:'fullscreen',fullscreen:false}}));assert.deepEqual(seen,[true]);}finally{f.close();}});

test('a confirmed guest on a protected page goes directly to signup',async()=>{const f=fixture(origin+'/catalog',false);try{await settle();assert.deepEqual(f.navigations,[{kind:'replace',url:'/signup'}]);assert(f.sent.some(m=>m.action==='session'&&m.loggedIn===false));assert(!f.sent.some(m=>m.action==='play'));}finally{f.close();}});

test('guest authentication, recovery and policy pages stay usable; protected links go to signup',async()=>{
 for(const path of ['/signup','/login','/new/login','/forgot','/reset','/appeals','/terms','/privacy']){const f=fixture(origin+path,false);try{await settle();assert.equal(f.navigations.length,0,path+' redirected unexpectedly');const link=f.w.document.createElement('a');link.href='/catalog';f.w.document.body.append(link);link.click();assert.deepEqual(f.navigations,[{kind:'assign',url:'/signup'}]);}finally{f.close();}}
});

test('an idle page detects a later sign-out with one slow account check',async()=>{const f=fixture();try{await settle();assert.equal(f.navigations.length,0);assert.deepEqual([...f.intervals.values()].map(v=>v.ms),[60000]);f.setSigned(false);await f.tick();assert.deepEqual(f.navigations,[{kind:'replace',url:'/signup'}]);assert.equal(f.requests.filter(p=>p==='/api/me').length,2);}finally{f.close();}});

test('HTML quota errors become clear JSON failures and never erase a saved session',async()=>{const f=fixture();try{await settle();const clears=f.sent.filter(m=>m.action==='session'&&m.loggedIn===false).length;f.setBackend(async()=>new Response('<!doctype html><title>Cloudflare limit</title>',{status:429,headers:{'Content-Type':'text/html','Retry-After':'60'}}));const response=await f.w.fetch('/api/catalog');assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'60');assert.match((await response.json()).error,/rate limited/);await assert.rejects(f.w.epikNativePlayer.sync(),/rate limited/);assert.equal(f.sent.filter(m=>m.action==='session'&&m.loggedIn===false).length,clears);assert.equal(f.navigations.length,0);await f.tick();assert.match(f.w.document.getElementById('epik-native-player-status').textContent,/rate limited/);assert.doesNotMatch(f.w.document.body.textContent,/Unexpected token|doctype/);}finally{f.close();}});

test('malformed account JSON is an outage rather than a confirmed sign-out',async()=>{const f=fixture();try{await settle();f.setBackend(async()=>new Response('<!doctype html>',{status:200,headers:{'Content-Type':'application/json'}}));await assert.rejects(f.w.epikNativePlayer.sync(),/temporarily unavailable/);assert(!f.sent.some(m=>m.action==='session'&&m.loggedIn===false));assert.equal(f.navigations.length,0);}finally{f.close();}});

test('idle refreshes do not repeat the session-persistence POST',async()=>{const f=fixture();try{await settle();await f.tick();await f.tick();assert.equal(f.requests.filter(p=>p==='/api/account/session/persist').length,1);assert.equal(f.requests.filter(p=>p==='/api/me').length,3);}finally{f.close();}});

test('the API error adapter preserves binary avatars, normal pages and external responses',async()=>{const f=fixture();try{await settle();f.setBackend(async()=>new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/png'}}));assert.deepEqual([...new Uint8Array(await(await f.w.fetch('/api/avatar-image')).arrayBuffer())],[1,2,3]);f.setBackend(async()=>new Response('<!doctype html>',{status:404,headers:{'Content-Type':'text/html'}}));assert.equal(await(await f.w.fetch('/signup')).text(),'<!doctype html>');assert.equal(await(await f.w.fetch('https://external.test/api/page')).text(),'<!doctype html>');const api=await f.w.fetch(new f.w.URL('/api/catalog',origin));assert.equal(api.status,404);assert.equal(api.headers.get('Content-Type'),'application/json; charset=utf-8');}finally{f.close();}});

test('unknown authentication during a quota outage cannot navigate from signup into protected pages',async()=>{
 const unavailable=async()=>new Response('<!doctype html><title>Cloudflare limit</title>',{status:429,headers:{'Content-Type':'text/html'}});
 const f=fixture(origin+'/signup',false,false,unavailable);try{await settle();const link=f.w.document.createElement('a');link.href='/catalog';f.w.document.body.append(link);const click=new f.w.MouseEvent('click',{bubbles:true,cancelable:true,button:0});assert.equal(link.dispatchEvent(click),false);await settle();assert.equal(f.location.pathname,'/signup');assert.equal(f.navigations.length,0);assert(!f.sent.some(m=>m.action==='session'&&m.loggedIn===false));assert.match(f.w.document.getElementById('epik-native-player-status').textContent,/rate limited/);}finally{f.close();}
});

test('unknown protected navigation waits for the existing account check before proceeding',async()=>{
 let resolve;const pending=new Promise(done=>{resolve=done});const f=fixture(origin+'/signup',true,false,async path=>String(path)==='/api/me'?pending:new Response('{"saved":true}',{headers:{'Content-Type':'application/json'}}));try{await settle();const link=f.w.document.createElement('a');link.href='/catalog';f.w.document.body.append(link);link.click();assert.equal(f.navigations.length,0);assert.equal(f.requests.filter(p=>p==='/api/me').length,1);resolve(new Response('{"loggedIn":true}',{headers:{'Content-Type':'application/json'}}));await settle();assert.deepEqual(f.navigations,[{kind:'assign',url:origin+'/catalog'}]);assert(f.sent.some(m=>m.action==='session'&&m.loggedIn===true));}finally{f.close();}
});

test('absolute public-site login forms remain inside the app without losing their fields',async()=>{
 const f=fixture(origin+'/login',false);try{await settle();const form=f.w.document.createElement('form');form.method='post';form.action=publicOrigin+'/login';const input=f.w.document.createElement('input');input.name='password';input.value='fixture-only';form.append(input);f.w.document.body.append(form);const event=new f.w.Event('submit',{bubbles:true,cancelable:true});assert.equal(form.dispatchEvent(event),true);assert.equal(form.action,origin+'/login');assert.equal(form.method,'post');assert.equal(new f.w.FormData(form).get('password'),'fixture-only');assert.equal(f.navigations.length,0);}finally{f.close();}
});

test('legacy absolute API requests go directly to Render with their method and body intact',async()=>{
 const f=fixture(origin+'/login',false);try{await settle();let received;f.setBackend(async(input,options)=>{received={input,options};return new Response('{"saved":true}',{headers:{'Content-Type':'application/json'}});});await f.w.fetch(publicOrigin+'/api/catalog');assert.equal(received.input,origin+'/api/catalog');const request=new Request(publicOrigin+'/login',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'identifier=fixture&password=fixture-only'});await f.w.fetch(request);assert.equal(received.input.url,origin+'/login');assert.equal(received.input.method,'POST');assert.equal(await received.input.text(),'identifier=fixture&password=fixture-only');await f.w.fetch('https://external.test/api/catalog');assert.equal(received.input,'https://external.test/api/catalog');}finally{f.close();}
});

test('public-site game links launch native gameplay and public login links stay internal',async()=>{
 const f=fixture();try{await settle();const play=f.w.document.getElementById('play');play.href=publicOrigin+'/play/crossroads/';play.click();await settle();assert.equal(f.sent.find(m=>m.action==='play')?.url,origin+'/play/crossroads/');const login=f.w.document.createElement('a');login.href=publicOrigin+'/login';f.w.document.body.append(login);const event=new f.w.MouseEvent('click',{bubbles:true,cancelable:true,button:0});assert.equal(login.dispatchEvent(event),true);assert.equal(login.href,origin+'/login');}finally{f.close();}
});

test('a hidden website cannot overwrite native or Studio test presence', async () => {
  const f = fixture();
  try {
    await settle();
    const active = value => f.w.dispatchEvent(new f.w.MessageEvent('epik-native-reply', {data:{kind:'game',active:value}}));
    active(true);
    const result = await f.w.fetch('/api/presence', {method:'POST'});
    assert.equal(result.status, 204);
    assert.equal(f.requests.includes('/api/presence'), false);
    active(false);
    await f.w.fetch('/api/presence', {method:'POST'});
    assert.equal(f.requests.includes('/api/presence'), true);
  } finally { f.close(); }
});
