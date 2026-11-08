import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {parse} from 'acorn';
import {classicTempPages,transformTempHTML} from '../src/temp-pages.js';
import {tempOriginalPath,tempURL} from '../src/temp-paths.js';
import {transformTempClient} from '../src/temp-client.js';
import {classicNavigation} from '../src/temp-assets.js';
const origin='https://epik.example';
const html=(body='<main><a href="/games">Games</a></main>')=>'<!doctype html><html><head><title>Test</title></head><body>'+body+'</body></html>';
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
 for(const p of ['/api/me','/download/Epikblox.zip','/play/test','https://other.example/login','//other.example/login','#x','?q=1','epikblox://play?game=x'])assert.equal(tempURL(p,origin),p);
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
test('unknown, malformed and API-like /temp routes cannot create new access surfaces',async()=>{const {site,calls}=fixture(()=>new Response('unexpected'));for(const p of ['/temp/api/me','/temp/download/Epikblox.zip','/temp/no-such-page','/temp/%61dmin','/temp/_client/api/me','/temp/_client/temp/login.js'])assert.equal((await site.fetch(new Request(origin+p))).status,404);assert.equal(calls.length,0);});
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
 assert.equal(doc.querySelector('form#loginForm').action,'/temp/login');for(const name of ['identifier','password','twoFactorCode'])assert.ok(doc.querySelector('[name="'+name+'"]'));assert.equal(doc.querySelectorAll('#temp-header').length,1);assert.equal(doc.querySelectorAll('#site-header').length,0);assert.equal(doc.querySelector('#login-factor').hidden,true);assert.ok(doc.querySelector('script[src="/temp/_client/new/client/pages/auth.js"]'));assert.equal(doc.querySelector('script[src*="shared-header"]'),null);assert.equal(doc.querySelector('head script').src,'/temp/_navigation.js');
});
test('real downloads template retains download URLs and unavailable platforms',async()=>{
 const input=await readFile(new URL('../epikblox-blank/public/new/download/index.html',import.meta.url),'utf8');const doc=new JSDOM(transformTempHTML(input,origin+'/download')).window.document;assert.equal(doc.querySelector('a[download="Epikblox.exe"]').getAttribute('href'),'/download/Epikblox.exe');assert.equal(doc.querySelectorAll('button[disabled]').length,2);
});
test('navigation handles dynamically inserted links/forms, immediate clicks and back/forward lifecycle',async()=>{
 const dom=new JSDOM(html(),{url:origin+'/temp/catalog',runScripts:'outside-only'}),{window:w}=dom;w.eval(classicNavigation);
 const a=w.document.createElement('a');a.href='/users/123';w.document.body.append(a);a.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));assert.equal(a.pathname,'/temp/users/123');
 const form=w.document.createElement('form');form.action='/logout';w.document.body.append(form);form.dispatchEvent(new w.Event('submit',{bubbles:true}));assert.equal(new URL(form.action).pathname,'/temp/logout');
 w.dispatchEvent(new w.Event('pagehide'));a.href='/games';w.dispatchEvent(new w.Event('pageshow'));assert.equal(a.pathname,'/temp/games');
 for(const path of ['/home','/login','/download','/users/123/inventory','/games/123/slug','/parents/safety'])assert.equal(w.__epikTempURL(path),tempURL(path,origin));
 const binary=w.document.createElement('a');binary.href='/download/Epikblox.zip';w.document.body.append(binary);await Promise.resolve();assert.equal(binary.pathname,'/download/Epikblox.zip');w.close();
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
 const dom=new JSDOM(html(),{url:origin+'/temp/downloads',runScripts:'outside-only'});dom.window.eval(classicNavigation);for(const p of ['/temp/downloads','/temp/login/index.html','/temp/new/login','/temp/','/temp/forums'])assert.equal(dom.window.__epikTempPathname(p),tempOriginalPath(p));dom.window.close();
});
test('downloads uses the deployed pinned asset override rather than stale new UI copy',async()=>{
 const {site,calls}=fixture(()=>new Response('stale'));let seen;const env={ASSETS:{async fetch(r){seen=r.url;return new Response(html('<a href="/download/Epikblox.zip" download>Download</a>'),{headers:{'Content-Type':'text/html'}});}}};const r=await site.fetch(new Request(origin+'/temp/downloads'),env);assert.equal(seen,origin+'/download/');assert.equal(calls.length,0);assert.match(await r.text(),/href="\/download\/Epikblox.zip"/);
});
test('review: unrelated block-local location aliases are untouched',()=>{const src=`const loc=globalThis.location; function f(){const loc={pathname:123}; return loc.pathname;} {const location={pathname:12}; console.log(location.pathname);}`;const out=transformTempClient(src,origin+'/test.js');assert.match(out,/return loc.pathname/);assert.match(out,/console.log\(location.pathname\)/);});
