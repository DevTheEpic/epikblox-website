import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {parse} from 'acorn';
import {classicTempPages,transformTempHTML} from '../src/temp-pages.js';
import {classicLogoPath,tempOriginalPath,tempURL} from '../src/temp-paths.js';
import {transformTempClient} from '../src/temp-client.js';
import {startCommunityUI} from '../epikblox-blank/public/community-ui.js';
const navigationBundle=await build({entryPoints:[fileURLToPath(new URL('../src/temp-navigation.js',import.meta.url))],bundle:true,format:'iife',platform:'browser',write:false});
const classicNavigation=navigationBundle.outputFiles[0].text;
const origin='https://epik.example';
const html=(body='<main><a href="/games">Games</a></main>')=>'<!doctype html><html><head><title>Test</title></head><body>'+body+'</body></html>';
test('signed-in Home keeps one stable Inventory link under repeated navigation updates',async()=>{
 for(const [home,expected] of [['/home','/inventory'],['/temp/home','/temp/inventory']]){
  const dom=new JSDOM(html('<a id="nav-inventory" href="/inventory">Inventory</a>'),{url:origin+home,runScripts:'outside-only'}),w=dom.window;
  const link=w.document.querySelector('#nav-inventory');
  if(home.startsWith('/temp/')) w.eval(classicNavigation);
  const events=[];
  let ui;
  const watch=new w.MutationObserver(records=>{
   events.push(...records);
   if(events.length>12){ui.dispose();w.dispatchEvent(new w.Event('pagehide'));watch.disconnect();}
  });
  watch.observe(link,{attributes:true,childList:true});
  try{
   ui=startCommunityUI(w,async()=>Response.json({}));
   for(let i=0;i<3;i++){w.document.body.append(w.document.createElement('div'));await new Promise(resolve=>setTimeout(resolve,0));}
   assert.equal(link.getAttribute('href'),expected);
   assert.equal(link.textContent,'Inventory');
   assert.ok(events.length<=5,'Inventory and presentation observers must converge');
  }finally{ui?.dispose();watch.disconnect();w.dispatchEvent(new w.Event('pagehide'));w.close();}
 }
});
function fixture(handler){const calls=[];const previous={scheduled(){},async fetch(request,env,ctx){calls.push({request,env,ctx});return handler(request,env,ctx);}};return {calls,previous,site:classicTempPages(previous)};}
test('normal requests are untouched, including APIs/assets and scheduled handler',async()=>{
 const response=new Response('unchanged',{headers:{ETag:'v1'}});const {site,calls,previous}=fixture(()=>response);
 for(const path of ['/','/home','/login','/download','/api/me','/new/games','/tempest']){const req=new Request(origin+path),env={},ctx={};assert.equal(await site.fetch(req,env,ctx),response);assert.equal(calls.at(-1).request,req);assert.equal(calls.at(-1).env,env);assert.equal(calls.at(-1).ctx,ctx);}
 assert.equal(site.scheduled,previous.scheduled);
});
test('all supported canonical pages, aliases and dynamic page forms map under /temp',()=>{
 for(const path of ['/home','/account','/catalog','/character','/characters','/login','/signup','/logout','/inventory','/forgot','/friends','/members','/about','/terms','/privacy','/BrickNews','/download','/parents','/create','/build','/admin','/banned','/appeals','/403','/404','/secret-button','/bobux','/search','/checkout','/games','/users','/users/123','/users/123/inventory','/parents/safety','/games/crossroads','/games/123/example','/games/community/12345678-1234-1234-1234-123456789012'])assert.equal(tempOriginalPath('/temp'+path),path);
 assert.equal(tempOriginalPath('/temp'),'/home');assert.equal(tempOriginalPath('/temp/downloads'),'/download');assert.equal(tempOriginalPath('/temp/login/index.html'),'/login');
});
test('URLs preserve search/hash and leave external/API/files/game launch alone',()=>{
 assert.equal(tempURL('/new/login?error=invalid_factor#form',origin),'/temp/login?error=invalid_factor#form');
 assert.equal(tempURL('/download',origin),'/temp/downloads');assert.equal(tempURL('/home',origin),'/temp');
 for(const p of ['/api/me','/download/Epikblox.zip','/api/gameplay-lab97/session','https://other.example/login','//other.example/login','#x','?q=1','epikblox://play?game=x'])assert.equal(tempURL(p,origin),p);
});
test('page GET maps original request and retains cookie, guards and metadata',async()=>{
 const {site,calls}=fixture(()=>new Response(html(),{headers:{'Content-Type':'text/html',ETag:'x','Content-Length':'999','Content-Encoding':'gzip'}}));
 const req=new Request(origin+'/temp/catalog?q=hat',{headers:{Cookie:'session=test','If-None-Match':'x',Range:'bytes=0-1'}});const env={},ctx={};
 const res=await site.fetch(req,env,ctx);assert.equal(calls[0].request.url,origin+'/catalog?q=hat');assert.equal(calls[0].request.headers.get('cookie'),'session=test');assert.equal(calls[0].request.headers.get('range'),null);assert.equal(calls[0].env,env);
 assert.match(await res.text(),/href="\/temp\/games"/);assert.equal(res.headers.get('etag'),null);assert.equal(res.headers.get('content-encoding'),null);assert.equal(res.headers.get('cache-control'),'private, no-store');
});
test('login POST sends same fields to existing handler and preserves cookie + errors',async()=>{
 const {site,calls}=fixture(()=>new Response(null,{status:303,headers:{Location:'/login?error=invalid_factor','Set-Cookie':'session=abc; Path=/; Secure'}}));
 const res=await site.fetch(new Request(origin+'/temp/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:'identifier=User&password=example&twoFactorCode=123456'}));
 assert.equal(calls[0].request.url,origin+'/login');assert.equal(await calls[0].request.text(),'identifier=User&password=example&twoFactorCode=123456');assert.equal(calls[0].request.headers.get('Origin'),origin);assert.equal(res.status,303);assert.equal(res.headers.get('location'),'/temp/login?error=invalid_factor');assert.match(res.headers.get('set-cookie'),/session=abc/);
});
test('auth success/logout, bans, profile absence and denied admin remain same status',async()=>{
 for(const [status,location]of [[303,'/home'],[303,'/login'],[303,'/banned'],[302,'/404'],[308,'/games/123/name']]){const {site}=fixture(()=>new Response(null,{status,headers:{Location:location}}));const r=await site.fetch(new Request(origin+'/temp/account'));assert.equal(r.status,status);assert.equal(r.headers.get('location'),tempURL(location,origin));}
 const {site}=fixture(()=>new Response(html('<main>Not authorized</main>'),{status:403,headers:{'Content-Type':'text/html','Content-Security-Policy':"default-src 'self'"}}));const r=await site.fetch(new Request(origin+'/temp/admin'));assert.equal(r.status,403);assert.equal(r.headers.get('Content-Security-Policy'),"default-src 'self'");
});
test('HEAD returns no body and same guard status',async()=>{const {site,calls}=fixture(()=>new Response(null,{status:403,headers:{'Content-Type':'text/html'}}));const r=await site.fetch(new Request(origin+'/temp/admin',{method:'HEAD'}));assert.equal(calls[0].request.method,'HEAD');assert.equal(r.status,403);assert.equal(await r.text(),'');});
test('unknown, malformed and API-like /temp routes cannot create new access surfaces',async()=>{const {site,calls}=fixture(()=>new Response('unexpected'));for(const p of ['/temp/api/me','/temp/download/Epikblox.zip','/temp/api/something','/temp/%61dmin','/temp/%2fapi/me','/temp/_client/api/me','/temp/_client/api/secret.js','/temp/_client/temp/login.js'])assert.equal((await site.fetch(new Request(origin+p))).status,404);assert.equal(calls.length,0);});
test('client requests go through existing guards, and denials are not rewritten as successful assets',async()=>{
 const {site,calls}=fixture(()=>new Response('denied',{status:403,headers:{'Content-Type':'text/plain'}}));const r=await site.fetch(new Request(origin+'/temp/_client/build/hub.js'));assert.equal(calls[0].request.url,origin+'/build/hub.js');assert.equal(r.status,403);assert.equal(await r.text(),'denied');
});
test('client compiler rebases navigation, pathname aliases and module imports, not API strings',()=>{
 const src=`import {a} from './site.js'; const loc=globalThis.location; const path=loc.pathname; location.href='/users/'+id; window.location.replace('/login'); history.pushState(null,'','/account'); fetch('/api/me'); const note="location.href='/login'";`;
 const out=transformTempClient(src,origin+'/new/client/pages/test.js');parse(out,{ecmaVersion:'latest',sourceType:'module'});
 assert.match(out,/\/temp\/_client\/new\/client\/pages\/site.js/);assert.match(out,/__epikTempPathname\(loc.pathname\)/);assert.match(out,/location.href=globalThis.__epikTempURL\('\/users\/\'\+id\)/);assert.match(out,/replace\(globalThis.__epikTempURL/);assert.match(out,/pushState\(null,'',globalThis.__epikTempURL/);assert.match(out,/fetch\('\/api\/me'\)/);assert.match(out,/const note="location.href='\/login'"/);
});
test('real login template retains all login/2FA fields and functionality scripts',async()=>{
 const input=await readFile(new URL('../epikblox-blank/public/new/login/index.html',import.meta.url),'utf8');const out=transformTempHTML(input,origin+'/login');const doc=new JSDOM(out).window.document;
 assert.equal(doc.querySelector('form#loginForm').action,'/temp/login');for(const name of ['identifier','password','twoFactorCode'])assert.ok(doc.querySelector('[name="'+name+'"]'));assert.equal(doc.querySelectorAll('#temp-header').length,1);assert.equal(doc.querySelectorAll('#site-header').length,0);assert.equal(doc.querySelector('#login-factor').hidden,true);assert.ok(doc.querySelector('script[src="/temp/_client/new/client/pages/auth.js"]'));assert.equal(doc.querySelector('script[src*="shared-header"]'),null);assert.equal(doc.querySelector('head script').src,'/temp/_navigation.js?v=nav-2');
});
test('real downloads template retains download URLs and unavailable platforms',async()=>{
 const input=await readFile(new URL('../epikblox-blank/public/new/download/index.html',import.meta.url),'utf8');const doc=new JSDOM(transformTempHTML(input,origin+'/download')).window.document;assert.equal(doc.querySelector('a[download="einstall.exe"]').getAttribute('href'),'/download/einstall.exe');assert.equal(doc.querySelectorAll('button[disabled]').length,2);
});
test('navigation handles dynamically inserted links/forms, immediate clicks and back/forward lifecycle',async()=>{
 const dom=new JSDOM(html(),{url:origin+'/temp/catalog',runScripts:'outside-only'}),{window:w}=dom;w.eval(classicNavigation);
 const a=w.document.createElement('a');a.href='/users/123';w.document.body.append(a);a.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));assert.equal(a.pathname,'/temp/users/123');
 const form=w.document.createElement('form');form.action='/logout';w.document.body.append(form);form.dispatchEvent(new w.Event('submit',{bubbles:true}));assert.equal(new URL(form.action).pathname,'/temp/logout');
 w.dispatchEvent(new w.Event('pagehide'));a.href='/games';w.dispatchEvent(new w.Event('pageshow'));assert.equal(a.pathname,'/temp/games');
 for(const path of ['/home','/login','/download','/users/123/inventory','/games/123/slug','/parents/safety'])assert.equal(w.__epikTempURL(path),tempURL(path,origin));
 const binary=w.document.createElement('a');binary.href='/download/Epikblox.zip';w.document.body.append(binary);await Promise.resolve();assert.equal(binary.pathname,'/download/Epikblox.zip');w.dispatchEvent(new w.Event('pagehide'));w.close();
});
test('Android updates keep the native bridge path after temp navigation observes the link',async()=>{
 const page=transformTempHTML(html(),origin+'/help');
 const dom=new JSDOM(page,{url:origin+'/temp/help',runScripts:'outside-only'}),w=dom.window;
 w.document.documentElement.dataset.epikApp='android';
 w.fetch=async()=>({ok:true,json:async()=>({loggedIn:false})});
 w.eval(classicNavigation);
 await new Promise(resolve=>setTimeout(resolve,5));
 const update=w.document.querySelector('[data-page-updates]');
 assert.equal(update?.pathname,'/app/check-updates');
 assert.ok(w.document.querySelector('#temp-header a[href="/temp/downloads"]'));
 w.dispatchEvent(new w.Event('pagehide'));
 w.close();
});
test('review: module-relative assets keep their original base and shadowed params are not rewritten',()=>{
 const src=`const loc=globalThis.location; const x=new URL('./a.wasm',import.meta.url); function other(loc){return loc.pathname;} function y(location){return location.pathname;} window.open('/account');`;
 const out=transformTempClient(src,origin+'/new/client/a.js');assert.match(out,/new URL\('\.\/a.wasm',"https:\/\/epik.example\/new\/client\/a.js"\)/);assert.match(out,/function other\(loc\)\{return loc.pathname;\}/);assert.match(out,/function y\(location\)\{return location.pathname;\}/);assert.match(out,/window.open\(globalThis.__epikTempURL\('\/account'\)\)/);
});
test('review: import maps and submit overrides stay within temp',()=>{
 const input=html(`<form action="/login"><button formaction="/signup">Register</button></form>`).replace('</head>',`<script type="importmap">{"imports":{"site":"/new/client/site.js","external":"https://cdn.example/a.js"},"scopes":{"/new/client/":{"site":"/new/client/site.js"}}}</script></head>`);
 const doc=new JSDOM(transformTempHTML(input,origin+'/login')).window.document;assert.equal(doc.querySelector('button[formaction]').getAttribute('formaction'),'/temp/signup');const data=JSON.parse(doc.querySelector('[type="importmap"]').textContent);assert.equal(data.imports.site,'/temp/_client/new/client/site.js');assert.equal(data.imports.external,'https://cdn.example/a.js');assert.ok(data.scopes['/temp/_client/new/client/']);
});
test('review: alias pathname emulation agrees with canonical backend route',()=>{
 const dom=new JSDOM(html(),{url:origin+'/temp/downloads',runScripts:'outside-only'});dom.window.eval(classicNavigation);for(const p of ['/temp/downloads','/temp/login/index.html','/temp/new/login','/temp/','/temp/forums'])assert.equal(dom.window.__epikTempPathname(p),tempOriginalPath(p));dom.window.dispatchEvent(new dom.window.Event('pagehide'));dom.window.close();
});
test('downloads uses the deployed pinned asset override rather than stale new UI copy',async()=>{
 const {site,calls}=fixture(()=>new Response('stale'));let seen;const env={ASSETS:{async fetch(r){seen=r.url;return new Response(html('<a href="/download/Epikblox.zip" download>Download</a>'),{headers:{'Content-Type':'text/html'}});}}};const r=await site.fetch(new Request(origin+'/temp/downloads'),env);assert.equal(seen,origin+'/download/');assert.equal(calls.length,0);assert.match(await r.text(),/href="\/download\/Epikblox.zip"/);
});
test('review: unrelated block-local location aliases are untouched',()=>{const src=`const loc=globalThis.location; function f(){const loc={pathname:123}; return loc.pathname;} {const location={pathname:12}; console.log(location.pathname);}`;const out=transformTempClient(src,origin+'/test.js');assert.match(out,/return loc.pathname/);assert.match(out,/console.log\(location.pathname\)/);});

test('every published HTML asset and dynamic document has a classic route',async()=>{
 const root=new URL('../',import.meta.url);
 const config=JSON.parse(await readFile(new URL('website-assets.json',root),'utf8'));
 const assets=Object.keys(JSON.parse(await readFile(new URL(config.baseline,root),'utf8'))).filter(p=>/\.html?$/i.test(p));
 assert(assets.length>0);
 const dynamic=['/play','/play/test','/play/crossroads','/play/community/123/demo','/users/1','/users/1/inventory','/games/1/house','/games/community/12345678-1234-1234-1234-123456789012','/build','/admin','/appeals','/api/gameplay-lab97','/api/gameplay-lab97/terrain106','/future/season/2027/','/news/Caf%C3%A9%20Tonight','/client-ui/0.4.4/','/client-ui/0.4.4-r1/'];
 const {site}=fixture(()=>new Response(html(),{headers:{'Content-Type':'text/html'}}));
 for(const path of new Set([...assets,...dynamic])){
  const scoped=tempURL(path,origin);
  assert(scoped==='/temp'||scoped.startsWith('/temp/'),path);
  assert(tempOriginalPath(scoped),path);
  const res=await site.fetch(new Request(origin+scoped));
  assert.equal(res.status,200,path);
  assert((await res.text()).includes('src="'+classicLogoPath+'"'),path);
 }
});
test('classic redirects keep new pages, clean filenames and directory slashes in scope',async()=>{
 const {site}=fixture(req=>{
  const p=new URL(req.url).pathname;
  if(p==='/stories/credits.html')return Response.redirect(origin+'/stories/credits?q=1#footer',307);
  if(p==='/stories')return Response.redirect(origin+'/stories/',308);
  return new Response(html('<a href="../catalog">Catalog</a><img src="photo.png">'),{headers:{'content-type':'text/html'}});
 });
 assert.equal((await site.fetch(new Request(origin+'/temp/stories/credits.html'))).headers.get('location'),'/temp/stories/credits?q=1#footer');
 assert.equal((await site.fetch(new Request(origin+'/temp/stories'))).headers.get('location'),'/temp/stories/');
 const page=await (await site.fetch(new Request(origin+'/temp/stories/'))).text();
 assert.match(page,/href="\/temp\/catalog"/);assert.match(page,/src="\/stories\/photo.png"/);
 assert.equal(tempURL('/play/test',origin),'/temp/play/test');
 assert.equal(tempURL('epikblox://play?game=test',origin),'epikblox://play?game=test');
});
test('extensionless data responses and private APIs do not become downloadable classic content',async()=>{
 const {site,calls}=fixture(()=>Response.json({secret:'fixture'}));
 const res=await site.fetch(new Request(origin+'/temp/not-a-web-page'));
 assert.equal(res.status,404);assert.doesNotMatch(await res.text(),/fixture/);
 assert.equal((await site.fetch(new Request(origin+'/temp/future-action',{method:'POST'}))).status,405);
 assert.equal(calls.length,1);
});
test('the supplied logo replaces header, secondary and dynamic brand images only',async()=>{
 const input=html('<header id="site-header"><img src="/EpicBloxLogo.png"></header><main><picture><source srcset="/EpicBloxLogo.png 2x"><img id="MainLogoImage" src="/assets/branding/epikblox-monochrome-2015-o.png" srcset="/EpicBloxLogo.png 2x" alt="EpikBlox"></picture><img src="/download/windows.svg" alt="Windows"><img src="/api/avatar-image?id=7" alt="Avatar"></main>').replace('</head>','<link rel="shortcut icon" href="/Epic.ico"></head>');
 const dom=new JSDOM(transformTempHTML(input,origin+'/signup'),{url:origin+'/temp/signup',runScripts:'outside-only'});
 const {window:w}=dom,doc=w.document;
 assert.equal(doc.querySelectorAll('#temp-header').length,1);
 assert.equal(doc.querySelector('.temp-brand img').getAttribute('src'),classicLogoPath);
 assert.equal(doc.querySelector('#MainLogoImage').getAttribute('src'),classicLogoPath);
 assert.equal(doc.querySelector('#MainLogoImage').hasAttribute('srcset'),false);
 assert.equal(doc.querySelector('source').getAttribute('srcset'),classicLogoPath);
 assert.equal(doc.querySelector('link[rel=icon]').getAttribute('href'),'/Epic.ico?v=epik');
 assert.equal(doc.querySelector('img[alt=Windows]').getAttribute('src'),'/download/windows.svg');
 assert.equal(doc.querySelector('img[alt=Avatar]').getAttribute('src'),'/api/avatar-image?id=7');
 w.eval(classicNavigation);const img=doc.createElement('img');img.src='/src/Logo.png';doc.body.append(img);
 await new Promise(resolve=>setTimeout(resolve,0));assert.equal(img.getAttribute('src'),classicLogoPath);
 const a=doc.createElement('a');a.href='/future/event';doc.body.append(a);await Promise.resolve();
 assert.equal(a.pathname,'/temp/future/event');w.dispatchEvent(new w.Event('pagehide'));w.close();
});
test('all HTML and denial documents include the classic header and preserve their status',async()=>{
 for(const [status,content,type] of [[200,'<p>Standalone credits</p>','text/html'],[403,'Access denied.','text/plain'],[404,'','text/plain']]){
  const {site}=fixture(()=>new Response(content,{status,headers:{'content-type':type}}));
  const res=await site.fetch(new Request(origin+'/temp/special/page'));
  assert.equal(res.status,status);const doc=new JSDOM(await res.text()).window.document;
  assert.equal(doc.querySelectorAll('#temp-header').length,1);assert(doc.querySelector('body[data-temp-classic]'));assert(doc.querySelector('head script[src="/temp/_navigation.js?v=nav-2"]'));
 }
});
test('logo file, browser router and both Windows ZIP URLs use their original bytes',async()=>{
 const bytes=await readFile(new URL('../epikblox-blank/public/temp/_logo.png',import.meta.url));
 assert(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 const config=JSON.parse(await readFile(new URL('../website-assets.json',import.meta.url),'utf8'));
 assert(config.overrides.some(e=>e.path===classicLogoPath));assert(config.overrides.some(e=>e.path==='/temp/_navigation.js'&&e.bundle));
 const {site}=fixture(()=>{throw Error('Unexpected route');});
 const seen=[],env={ASSETS:{fetch(req){seen.push(new URL(req.url).pathname);return new Response(req.method==='HEAD'?null:bytes,{headers:{'content-type':'image/png'}});}}};
 assert.deepEqual(Buffer.from(await (await site.fetch(new Request(origin+classicLogoPath),env)).arrayBuffer()),bytes);
 assert.equal((await site.fetch(new Request(origin+classicLogoPath,{method:'POST'}),env)).status,405);
 await site.fetch(new Request(origin+'/temp/_navigation.js',{method:'HEAD'}),env);assert.deepEqual(seen,[classicLogoPath,'/temp/_navigation.js']);
 for(const path of ['/download/einstall.exe','/download/Epikblox.zip','/download/Epikblox%20Windows.zip','/download/Epikblox64.zip'])assert.equal(tempURL(path,origin),path);
});
