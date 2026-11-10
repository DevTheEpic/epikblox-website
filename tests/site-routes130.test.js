import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {JSDOM} from 'jsdom';
import {canonicalPagePath130 as pathFor,pageURL130 as urlFor,cleanPageHTML130,cleanRoutes130} from '../src/site-routes130.js';
const origin='https://epikblox-website.justusguy421.workers.dev';
test('every existing new page has a canonical address while assets/APIs/launches retain their paths',()=>{
 for(const [source,dest] of [['/','/home'],['/new','/home'],['/new/','/home'],['/new/index.html','/home'],['/new/home/index.html','/home'],['/home/','/home'],['/new/games/','/games'],['/new/users/123/','/users/123'],['/new/users/123/inventory/','/users/123/inventory'],['/new/games/123/my-game/','/games/123/my-game'],['/new/parents/safety/','/parents/safety'],['/new/checkout/','/checkout'],['/new/search/','/search'],['/new/bonus/','/bobux']])assert.equal(pathFor(source),dest,source);
 for(const source of ['/api/me','/play/fencing/','/native-desktop/updates/latest.json','/download/Epikblox.exe','/new/theme.js','/new/client/site.js','/new/build/hub.js','/new/assets/a.webp','/new/navbar.html','//example.com/new/home','/new/%61dmin','/new/../api/me'])assert.equal(pathFor(source),null,source);
});
test('query strings, fragments, external destinations and download URLs survive normalization',()=>{
 assert.equal(urlFor('/new/checkout/?package=400'),'/checkout?package=400');assert.equal(urlFor('/new/terms/#purchases-and-chargebacks'),'/terms#purchases-and-chargebacks');assert.equal(urlFor(origin+'/new/search/?q=a%26b&gamesPage=2',origin),'/search?q=a%26b&gamesPage=2');assert.equal(urlFor('https://example.com/new/home',origin),'https://example.com/new/home');assert.equal(urlFor('#section',origin),'#section');assert.equal(urlFor('epikblox://play?game=crossroads',origin),'epikblox://play?game=crossroads');
});
test('old links redirect once; clean pages invoke existing handlers with cookies and queries',async()=>{
 const seen=[],env={},ctx={},previous={scheduled(){},fetch:async(r,e,c)=>{seen.push({url:r.url,method:r.method,cookie:r.headers.get('Cookie'),env:e,ctx:c});return new Response('<a href="/new/account/">Account</a>',{headers:{'Content-Type':'text/html'}});}},worker=cleanRoutes130(previous);
 const redirect=await worker.fetch(new Request(origin+'/new/games/?q=hello'),env,ctx);assert.equal(redirect.status,308);assert.equal(redirect.headers.get('Location'),'/games?q=hello');assert.equal(seen.length,0);
 const result=await worker.fetch(new Request(origin+'/games?q=hello',{headers:{Cookie:'session=fixture'}}),env,ctx);assert.equal(result.status,200);assert.equal(seen[0].url,origin+'/new/games/?q=hello');assert.equal(seen[0].cookie,'session=fixture');assert.equal(seen[0].env,env);assert.equal(seen[0].ctx,ctx);assert.equal(worker.scheduled,previous.scheduled);assert.match(await result.text(),/href="\/account"/);
});
test('community game canonical slugs do not produce self redirects',async()=>{
 const canonical='/games/3/example-game';
 const worker=cleanRoutes130({fetch:async r=>{
  const path=new URL(r.url).pathname.slice(4);
  if(path!==canonical)return new Response(null,{status:302,headers:{Location:'/new'+canonical}});
  return new Response('<h1>Game</h1>',{headers:{'Content-Type':'text/html'}});
 }});
 const page=await worker.fetch(new Request(origin+canonical));assert.equal(page.status,200);
 const renamed=await worker.fetch(new Request(origin+'/games/3/old-name'));assert.equal(renamed.status,302);assert.equal(renamed.headers.get('Location'),canonical);
});
test('login/logout POST preserve body, method, cookies and response cookies; HEAD has no body',async()=>{
 for(const route of ['login','logout','signup']){
 let forwarded;const worker=cleanRoutes130({fetch:async r=>{forwarded={method:r.method,path:new URL(r.url).pathname,body:await r.text(),cookie:r.headers.get('Cookie')};return new Response(null,{status:303,headers:{Location:'/new/','Set-Cookie':'session=changed; HttpOnly; Secure'}});}});
 const response=await worker.fetch(new Request(origin+'/'+route,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Cookie:'session=fixture'},body:'username=fixture&password=test-only'}));assert.deepEqual(forwarded,{method:'POST',path:'/new/'+route,body:'username=fixture&password=test-only',cookie:'session=fixture'});assert.equal(response.headers.get('Location'),'/home');assert.match(response.headers.get('Set-Cookie'),/HttpOnly/);
 }
 const worker=cleanRoutes130({fetch:async()=>new Response(null,{status:200,headers:{'Content-Type':'text/html'}})});const response=await worker.fetch(new Request(origin+'/games',{method:'HEAD'}));assert.equal(response.status,200);assert.equal(await response.text(),'');
});
test('authorization failures and account redirects are preserved without template fallbacks',async()=>{
 for(const route of ['/home','/admin','/build','/create','/users/123','/users/123/inventory'])for(const status of [401,403,404,503]){
 const worker=cleanRoutes130({fetch:async()=>new Response('Denied',{status,headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})});const response=await worker.fetch(new Request(origin+route));assert.equal(response.status,status);assert.equal(await response.text(),'Denied');
 }
 const worker=cleanRoutes130({fetch:async()=>new Response(null,{status:303,headers:{Location:'/new/login?return=%2Fnew%2Fhome'}})});assert.equal((await worker.fetch(new Request(origin+'/home'))).headers.get('Location'),'/login?return=%2Fnew%2Fhome');
});
test('API, protocol, download and private asset requests keep their destination and bytes',async()=>{
 for(const route of ['/api/search?q=hello','/api/account/discord/callback?code=fixture','/play/fencing/','/download/Epikblox.exe','/new/build/hub.js','/new/client/site.js','/native-desktop/updates/latest.json']){
 const raw=new Response('binary',{headers:{'Content-Type':'application/octet-stream',ETag:'original'}});
 let received;
 const worker=cleanRoutes130({fetch:async r=>{received=r;return raw;}});
 const request=new Request(origin+route),response=await worker.fetch(request);
 assert.equal(received,request);
 const expectedType=route.endsWith('.js')?'text/javascript':route.endsWith('.json')?'application/json':null;
 if(expectedType)assert.equal(response.headers.get('Content-Type'),expectedType);
 else assert.equal(response,raw);
 assert.equal(response.headers.get('ETag'),'original');
 assert.equal(await response.text(),'binary');
 }
});
test('HTML transformation preserves script bodies, artwork, forms and styles',()=>{
 const html=`<head><script type="module" src="/new/navigation-context.js"></script><style>a{color:red}</style></head><a href="/new/games/123/name?x=1&amp;y=2#servers">Game</a><form action="/new/login" method="post"><input name="password"></form><img src="/new/images/logo.png"><a href="/download/Epikblox.exe">Download</a><script>const text='<a href="/new/home">';</script><!-- <a href="/new/home"> -->`;
 const output=cleanPageHTML130(html,origin);assert.match(output,/src="\/site-navigation130.js"/);assert.match(output,/href="\/games\/123\/name\?x=1&amp;y=2#servers"/);assert.match(output,/action="\/login" method="post"/);assert.match(output,/const text='<a href="\/new\/home">'/);assert.match(output,/<img src="\/new\/images\/logo.png">/);assert.match(output,/<style>a\{color:red\}<\/style>/);
});
test('navigation observes dynamic links and forms, and converts links before immediate clicks',async()=>{
 const dom=new JSDOM('<!doctype html><a id="a" href="/new/account/">Account</a><form action="/new/logout"></form>',{url:origin+'/home',runScripts:'outside-only'}),w=dom.window;w.pageURL130=urlFor;const code=(await fs.readFile('epikblox-blank/public/site-navigation130.js','utf8')).replace("import {pageURL130} from '/site-paths130.js';",'const pageURL130=window.pageURL130;');w.eval(code);assert.equal(w.document.querySelector('#a').getAttribute('href'),'/account');assert.equal(w.document.querySelector('form').getAttribute('action'),'/logout');
 const a=w.document.createElement('a');a.href='/new/users/123/';w.document.body.append(a);a.addEventListener('click',e=>e.preventDefault());a.click();assert.equal(a.getAttribute('href'),'/users/123');a.href='/new/terms/#purchases-and-chargebacks';await new Promise(r=>w.setTimeout(r,0));assert.equal(a.getAttribute('href'),'/terms#purchases-and-chargebacks');w.close();
});
