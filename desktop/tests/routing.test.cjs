const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {SITE,gameRoute,safeWebURL,createRouter}=require('../routing.cjs');
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'epik-desktop-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const files={'/game.js':'LOCAL ENGINE','/sound.wav':'0123456789','/forums.html':'FORUMS'};
 for(const page of ['home','catalog','account','login','games','users','build','admin','banned','appeals'])files['/'+page+'/index.html']='LOCAL '+page;
 const manifest={files:{}};for(const [key,value]of Object.entries(files)){await fs.mkdir(path.dirname(dir+key),{recursive:true});await fs.writeFile(dir+key,value);manifest.files[key]={type:key.endsWith('.html')?'text/html':'text/plain'};}
 const requests=[],router=createRouter({engineRoot:dir,manifest,gameHTML:'<body data-game="crossroads">BUNDLED GAME</body>',renderCommunity:data=>'BUNDLED PAGE '+data.name,remoteFetch:async req=>{requests.push(req);return req.url.includes('/api/community-games/7')?Response.json({name:'My Place'}):new Response('LIVE');}});
 return{router,requests};
}
test('social and account pages stay current online; Build and engine remain installed',async t=>{
 const s=await fixture(t);for(const page of ['home','catalog','account','login','games','build','admin','banned','appeals'])for(const suffix of ['','/','/index.html'])assert.equal(await(await s.router(new Request(SITE+'/'+page+suffix))).text(),page==='build'?'LOCAL build':'LIVE');
 assert.equal(await(await s.router(new Request(SITE+'/users/123'))).text(),'LIVE');assert.equal(await(await s.router(new Request(SITE+'/forums'))).text(),'LIVE');assert.equal(await(await s.router(new Request(SITE+'/game.js?v=99'))).text(),'LOCAL ENGINE');assert.equal(s.requests.length,26);
});
test('official/community gameplay uses packaged HTML; game detail pages stay online',async t=>{
 const s=await fixture(t);for(const page of ['/play/test/','/play/doomspire/','/play/community/123/my-place'])assert.match(await(await s.router(new Request(SITE+page))).text(),/BUNDLED GAME/);
 assert.equal(s.requests.length,0);assert.deepEqual(gameRoute(SITE+'/play/community/123/a-game'),{attribute:'data-community',id:'123'});assert.equal((await s.router(new Request(SITE+'/play/unknown/'))).status,404);
 assert.equal(await(await s.router(new Request(SITE+'/games/7/my-place'))).text(),'LIVE');assert.equal(s.requests[0].url,SITE+'/games/7/my-place');
});
test('API data, cookies, POST bodies and downloads pass through unchanged',async t=>{
 const s=await fixture(t),request=new Request(SITE+'/api/login',{method:'POST',headers:{Cookie:'session=fixture',Origin:SITE,'Content-Type':'application/json'},body:JSON.stringify({name:'Fixture',password:'test-only'})});await s.router(request);assert.equal(s.requests.at(-1),request);assert.equal(s.requests.at(-1).headers.get('Cookie'),'session=fixture');assert.equal((await s.requests.at(-1).json()).name,'Fixture');
 for(const p of ['/api/me','/api/community-games/123/map','/api/multiplayer-ticket?game=test','/api/creations/123','/download/latest.yml','/download/Epikblox.exe'])assert.equal(await(await s.router(new Request(SITE+p))).text(),'LIVE');
});
test('bundled media supports seeking and rejects invalid ranges',async t=>{const s=await fixture(t);let r=await s.router(new Request(SITE+'/sound.wav',{headers:{Range:'bytes=2-5'}}));assert.equal(r.status,206);assert.equal(r.headers.get('Content-Range'),'bytes 2-5/10');assert.equal(await r.text(),'2345');r=await s.router(new Request(SITE+'/sound.wav',{headers:{Range:'bytes=-3'}}));assert.equal(await r.text(),'789');assert.equal((await s.router(new Request(SITE+'/sound.wav',{headers:{Range:'bytes=99-100'}}))).status,416);assert.equal(await(await s.router(new Request(SITE+'/sound.wav',{method:'HEAD'}))).text(),'');});
test('unknown pages and executable assets never fall back to downloaded code; traversal is rejected',async t=>{const s=await fixture(t);for(const p of ['/missing.js','/vendor/missing.wasm'])assert.equal((await s.router(new Request(SITE+p))).status,404);for(const p of ['/..%2fsecret.js','/%5csecret.js','/x%00.js'])assert.equal((await s.router(new Request(SITE+p))).status,400);assert.equal(s.requests.length,0);for(const url of ['file:///C:/Windows/test','javascript:alert(1)','https://user:pass@example.com','data:text/html,x'])assert.equal(safeWebURL(url),null);assert.equal(gameRoute('https://example.com/play/test'),null);});
test('network failures return JSON for live API calls',async()=>{const router=createRouter({engineRoot:__dirname,manifest:{files:{}},gameHTML:'',remoteFetch:async()=>{throw Error('offline');}});const api=await router(new Request(SITE+'/api/me'));assert.equal(api.status,503);assert.match((await api.json()).error,/connection/);});
test('the app startup update screen and script are app-owned and never fetch remote executable code',async()=>{
 const router=createRouter({engineRoot:__dirname,manifest:{files:{}},gameHTML:'',startupHTML:'LOCAL STARTUP',startupScript:'LOCAL UPDATER UI',remoteFetch:()=>assert.fail('startup must not depend on the website')});
 const page=await router(new Request(SITE+'/__app/startup'));assert.equal(await page.text(),'LOCAL STARTUP');assert.equal(page.headers.get('Cache-Control'),'no-store');
 const script=await router(new Request(SITE+'/__app/startup.js'));assert.equal(await script.text(),'LOCAL UPDATER UI');assert.match(script.headers.get('Content-Type'),/javascript/);
 const head=await router(new Request(SITE+'/__app/startup',{method:'HEAD'}));assert.equal(await head.text(),'');
});
test('app download pages redirect home while update feed downloads remain online',async t=>{
 const s=await fixture(t);
 for(const route of ['/download','/download/','/download/index.html']){const r=await s.router(new Request(SITE+route));assert.equal(r.status,302);assert.equal(r.headers.get('Location'),SITE+'/home/');}
 assert.equal(s.requests.length,0);
 assert.equal(await(await s.router(new Request(SITE+'/download/latest.yml'))).text(),'LIVE');
});
test('legal pages always fetch the current policy and never fall back to an outdated agreement',async t=>{
 const s=await fixture(t);
 for(const route of ['/terms','/terms/','/terms/index.html','/privacy','/privacy/'])assert.equal(await(await s.router(new Request(SITE+route))).text(),'LIVE');
 assert.equal(s.requests.length,5);
 const offline=createRouter({engineRoot:__dirname,manifest:{files:{}},gameHTML:'',remoteFetch:async()=>{throw Error('offline');}});
 const response=await offline(new Request(SITE+'/terms'));assert.equal(response.status,503);assert.match(await response.text(),/before agreeing/);
});
test('packaged app contains pages, font, Build, chat fixes, original icon and local engine resources',async()=>{
 const root=path.resolve(__dirname,'..'),manifest=JSON.parse(await fs.readFile(path.join(root,'engine/manifest.json'))),html=await fs.readFile(path.join(root,'game.html'),'utf8');
 for(const p of ['/home/index.html','/login/index.html','/account/index.html','/catalog/index.html','/build/index.html','/build/client.js','/build/hub.js','/font.ttf','/epikfont.css','/responsive.css','/game.js','/chat-bubbles.js','/safechat.js','/vendor/rapier/rapier.mjs','/vendor/three/build/three.module.js','/src/Avatar-2008.glb','/src/walk.mp3','/src/jump.wav','/src/fall.wav','/Epic.ico'])assert(manifest.files[p],p);
 assert(!html.includes('cdn.jsdelivr'));assert.match(html,/data-game="crossroads"/);
 for(const [p,f]of Object.entries(manifest.files)){assert(!/\.(exe|apk)$/.test(p));assert.equal((await fs.stat(path.join(root,'engine',p))).size,f.size,p);}
});

test('warm conditional requests avoid disk reads and app upgrades invalidate validators',async t=>{
 const {createHash}=require('node:crypto'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'epik-etag-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const body='immutable engine',sha256=createHash('sha256').update(body).digest('hex');await fs.writeFile(path.join(dir,'game.js'),body);
 const events=[],make=version=>createRouter({engineRoot:dir,manifest:{engineVersion:version,files:{'/game.js':{type:'text/javascript',size:Buffer.byteLength(body),sha256}}},gameHTML:'',remoteFetch:()=>assert.fail('must stay bundled'),onMetric:e=>events.push(e)});
 const router=make('v1'),first=await router(new Request(SITE+'/game.js'));assert.equal(await first.text(),body);const etag=first.headers.get('ETag');
 for(let i=0;i<10;i++)assert.equal((await router(new Request(SITE+'/game.js',{headers:{'If-None-Match':etag}}))).status,304);
 assert.equal(events.filter(e=>e.name==='stat').length,1);assert.equal(events.filter(e=>e.name==='read').length,1);
 const upgraded=await make('v2')(new Request(SITE+'/game.js',{headers:{'If-None-Match':etag}}));assert.equal(upgraded.status,200);assert.notEqual(upgraded.headers.get('ETag'),etag);await upgraded.arrayBuffer();
 const ranged=await router(new Request(SITE+'/game.js',{headers:{Range:'bytes=0-2','If-Range':'"stale"'}}));assert.equal(ranged.status,200);await ranged.arrayBuffer();
});

test('game deep links require an account and preserve the native game route',async()=>{
 const router=createRouter({engineRoot:__dirname,manifest:{files:{}},gameHTML:'<body data-game="crossroads">',authenticateGame:async()=>false,remoteFetch:()=>assert.fail('game stays installed')});
 for(const route of ['/play/test/','/new/play/terrian-test/','/play/community/7/']){const r=await router(new Request(SITE+route));assert.equal(r.status,302);assert.equal(r.headers.get('Location'),SITE+'/new/login/');}
});

test('community games are not limited to Featured and old/new addresses retain their game id',async t=>{const s=await fixture(t);for(const id of ['1','7','1234567'])for(const prefix of ['','/new']){const route=prefix+'/play/community/'+id+'/player-made-game';const r=await s.router(new Request(SITE+route));assert.equal(r.status,200);assert.match(await r.text(),new RegExp('data-community="'+id+'"'));assert(require('../routing.cjs').isGameLocation(SITE+route));}});
test('network failure during game authentication offers Retry without logging the player out',async()=>{const router=createRouter({engineRoot:__dirname,manifest:{files:{}},gameHTML:'',authenticateGame:async()=>{throw Error('offline');},remoteFetch:async()=>{throw Error('offline');}});const r=await router(new Request(SITE+'/play/community/7/a-game?serverId=123'));assert.equal(r.status,503);assert.equal(r.headers.get('Location'),null);const html=await r.text();assert.match(html,/Retry/);assert(html.includes('/play/community/7/a-game?serverId=123'));});
