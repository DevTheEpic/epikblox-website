import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import {latestTask,assetBytes} from '../epikblox-blank/public/asset-loading.js';
import {createPreviewRenderLoop} from '../epikblox-blank/public/preview-render-loop.js';
const source=async file=>(await readFile(new URL('../epikblox-blank/public/'+file,import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replaceAll('export ','');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('rapid equipment changes coalesce and obsolete/disposed appearances never commit',async()=>{
 let release;const prepared=[],committed=[],discarded=[];
 const sync=latestTask(async value=>{prepared.push(value);if(value===0)await new Promise(resolve=>release=resolve);return {value};},state=>committed.push(state.value),state=>discarded.push(state.value));
 const first=sync.update(0);let last;for(let i=1;i<=100;i++)last=sync.update(i);release();await first;await last;
 assert.deepEqual(prepared,[0,100]);assert.deepEqual(committed,[100]);assert.deepEqual(discarded,[0]);
 let finish;const leaving=latestTask(()=>new Promise(resolve=>finish=resolve),()=>assert.fail('Disposed appearance committed'),state=>discarded.push(state.value));
 const pending=leaving.update(1);leaving.dispose();finish({value:1});assert.equal((await pending).status,'superseded');assert.equal(discarded.at(-1),1);
});

test('transient asset failures retry once, missing assets do not retry, and failures can recover',async t=>{
 let calls=0,mode=503;t.mock.method(globalThis,'fetch',async()=>{calls++;return mode===200?new Response('bytes'):new Response(null,{status:mode});});
 await assert.rejects(assetBytes('/transient-fixture'));assert.equal(calls,2);
 mode=200;assert.equal(new TextDecoder().decode(await assetBytes('/transient-fixture')),'bytes');assert.equal(calls,3);
 mode=404;await assert.rejects(assetBytes('/missing-fixture'));assert.equal(calls,4);
 mode=200;const a=assetBytes('/shared-fixture'),b=assetBytes('/shared-fixture');assert.equal(a,b);await a;assert.equal(calls,5);
});

test('authorized Character controls remain usable with a stalled face list and wardrobe requests start together',async()=>{
 const dom=new JSDOM(await readFile(new URL('../epikblox-blank/public/character/index.html',import.meta.url),'utf8'),{url:'https://example.test/character'}),w=dom.window,requests=[];
 const dependencies={document:w.document,location:w.location,addEventListener:w.addEventListener.bind(w),Image:w.Image,Option:w.Option,AbortSignal,console,
  createAvatarPreview:async()=>({setAppearance:async()=>({ok:true}),setLocked(){},dispose(){}}),LOCK_ICON:'lock',requireUser:async()=>({username:'Fixture',data:{face:'saved-face'}}),
  materialChoices:[],canChooseMaterial:()=>false,materialFor:()=> 'normal',palette:{Yellow:'#f5cd30'},defaults:{head:'#f5cd30'},queueCatalogPreview(){},isFaceId:()=>true,
  cardWindow:()=>({set(){},dispose(){}}),debounce:fn=>Object.assign(fn,{cancel(){}}),
  fetch:async url=>{requests.push(url);if(url==='/api/faces')return new Promise(()=>{});return Response.json(url.endsWith('creations')?{items:[]}:{items:[],owned:[]});}};
 const run=new Function(...Object.keys(dependencies),'return (async()=>{'+await source('pages/character.js')+'})();');
 await run(...Object.values(dependencies));await tick();
 assert.equal(w.document.getElementById('character-content').hidden,false);
 const face=w.document.querySelector('select[name="face"]');assert.equal(face.value,'saved-face');face.value='Frown';face.dispatchEvent(new w.Event('change'));
 assert.equal(face.value,'Frown');assert(requests.includes('/api/catalog'));assert(requests.includes('/api/catalog/creations'));dom.window.close();
});

test('large catalogs mount a bounded window, retain unchanged cards, and debounce search',async()=>{
 const dom=new JSDOM('<main><div id="cards"></div></main>'),document=dom.window.document,cancelled=[];
 const {cardWindow,debounce}=new Function('document','cancelAvatarPreview',await source('card-window.js')+';return {cardWindow,debounce};')(document,img=>cancelled.push(img));
 let created=0;const grid=cardWindow(document.getElementById('cards'),item=>{created++;const card=document.createElement('article');card.dataset.id=item.id;card.append(document.createElement('img'));return card;});
 const items=Array.from({length:10000},(_,id)=>({id}));grid.set(items);assert.equal(document.querySelectorAll('article').length,24);const first=document.querySelector('article');grid.set(items);assert.equal(document.querySelector('article'),first);assert.equal(created,24);
 document.querySelector('nav button:last-child').click();assert.equal(document.querySelectorAll('article').length,24);assert.equal(cancelled.length,24);
 let searches=0;const search=debounce(()=>searches++,1);for(let i=0;i<100;i++)search();await new Promise(r=>setTimeout(r,10));assert.equal(searches,1);grid.dispose();dom.window.close();
});

test('Games uses one ratings request and live connection; unchanged counts preserve pagination focus',async()=>{
 const dom=new JSDOM('<h1 id="games-heading"></h1><span id="game-count"></span><div id="empty"></div><div id="game-list"><article class="Game" data-name="Example" data-category="battle"><span data-rating-summary="example"></span></article></div><nav id="game-pages"></nav>',{url:'https://example.test/games'}),w=dom.window;
 let requests=0,connections=0,onCounts;const state={q:'',c:'all',m:'Featured',page:'1'};
 const dependencies={document:w.document,location:w.location,URLSearchParams,console,addEventListener:w.addEventListener.bind(w),communityGameCard(){throw Error('No fixture community games');},
  watchGameActivity(options){connections++;onCounts=options.onCounts;return ()=>{};},renderRating(){},browse:(_m,render)=>{render(state);return {setPage(){}};},rankedGameOrder:cards=>cards,gamePage:cards=>({page:1,pages:2,total:9,items:cards}),
  reliableJSON:async url=>{if(url.includes('ratings')){requests++;return {games:[]};}return {games:[]};}};
 await new Function(...Object.keys(dependencies),'return (async()=>{'+await source('pages/games.js')+'})();')(...Object.values(dependencies));
 assert.equal(requests,1);assert.equal(connections,1);const link=w.document.querySelector('#game-pages a');link.focus();onCounts(new Map([['example',1]]));onCounts(new Map([['example',1]]));assert.equal(w.document.activeElement,link);assert.equal(w.document.querySelector('#game-pages a'),link);dom.window.close();
});

test('locked previews stop idle frames, resume for changes, and discard loads after disposal',async()=>{
 const w=new JSDOM('<div id="host"></div>').window,frames=new Map();let frame=0,renders=0,disposals=0,warmed=0;
 const base=new T.Group();for(const [i,name] of ['head','torso','leftarm','rightarm','leftleg','rightleg'].entries()){const p=new T.Mesh(new T.BoxGeometry(1,1,1));p.name=name;p.position.y=i;base.add(p);}
 class Renderer {constructor(){this.domElement=w.document.createElement('canvas');}setPixelRatio(){}setSize(){}render(){renders++;}dispose(){disposals++;}}
 class Controls extends T.EventDispatcher {constructor(){super();this.target=new T.Vector3();this.touches={};}update(){}dispose(){}}
 class Observer{observe(){}disconnect(){}}
 let resolveFace;const deps={T:{...T,WebGLRenderer:Renderer},GLTFLoader:class{async parseAsync(){return {scene:base};}},OrbitControls:Controls,clone:model=>model.clone(true),assetBytes:async()=>new ArrayBuffer(0),latestTask,bounded:async p=>p,
  document:w.document,addEventListener:w.addEventListener.bind(w),removeEventListener:w.removeEventListener.bind(w),requestAnimationFrame:fn=>{frames.set(++frame,fn);return frame;},cancelAnimationFrame:id=>frames.delete(id),ResizeObserver:Observer,IntersectionObserver:Observer,performance,
  createSoftwareAvatarRenderer(){throw Error('Unexpected fallback');},createAvatarSurfaces:async()=>()=>{},createBustusOverride:async()=>({apply:async()=>{},restore(){}}),accessoryAnchors(){},attachAccessories(){},prepareAccessories:async()=>true,prepareCreationAccessories:async()=>({ok:true,loaded:[]}),applyCreationAccessories(){},loadCreationInfos:async()=>[],prepareAvatarFace:async face=>face==='slow'?new Promise(resolve=>resolveFace=resolve):{ok:true},prepareAvatarClothing:async()=>({ok:true,textures:{}}),applyAvatarFace(){},setAvatarClothingTextures(){},setAvatarBlank(){},fitCreationAccessory(){},clearCreationAccessories(){},warmAvatar:async()=>{warmed++;},loadWaterNormals:async()=>{}};
 deps.createPreviewRenderLoop=createPreviewRenderLoop;
 const create=new Function(...Object.keys(deps),await source('avatar-preview.js')+';return createAvatarPreview;')(...Object.values(deps));
 const view=await create(w.document.getElementById('host'),{autoRotate:false});await view.setAppearance({});
 for(const [id,callback] of [...frames]){frames.delete(id);callback(1000);}const idle=renders;assert.equal(frames.size,0);assert.equal(renders,idle);assert.equal(warmed,1);
 const late=view.setAppearance({face:'slow'});await tick();view.dispose();resolveFace({ok:true});await late;assert.equal(renders,idle);assert.equal(frames.size,0);assert.equal(disposals,1);for(let i=0;i<20;i++){const repeated=await create(w.document.getElementById('host'),{autoRotate:false});await repeated.setAppearance({});repeated.dispose();}assert.equal(disposals,21);assert.equal(frames.size,0);w.close();
});

test('face and clothing failures report fallback, invalidate failed cache entries, and recover',async()=>{
 let fail=true;const image={width:585,height:559},calls=[];
 const TextureLoader=class{async loadAsync(){return new T.Texture(image);}},ImageLoader=class{async loadAsync(){return image;}};
 const deps={T:{...T,TextureLoader,ImageLoader},assetImage:async url=>{calls.push(url);if(fail)throw Object.assign(Error('missing'),{transient:false});return image;},bounded:async p=>p,cleanClothingImage:async image=>image,SURFACE_ATLAS_URL:'/atlas',createSurfaceTexture:()=>new T.Texture(image),isFaceId:()=>true,faceImageUrl:id=>'/face/'+id,isCreationId:()=>true,creationImageUrl:id=>'/clothing/'+id,surfaceColorGLSL:''};
 const module=new Function(...Object.keys(deps),await source('avatar-surfaces.js')+';return {prepareAvatarFace,prepareAvatarClothing};')(...Object.values(deps));
 const first=await module.prepareAvatarFace('custom');assert.equal(first.ok,false);assert.equal(first.status,'missing');
 const clothing=await module.prepareAvatarClothing([{id:'shirt-fixture',kind:'shirt'}]);assert.equal(clothing.ok,false);assert.equal(clothing.resources.shirt.status,'missing');
 fail=false;assert.equal((await module.prepareAvatarFace('custom')).ok,true);assert.equal((await module.prepareAvatarClothing([{id:'shirt-fixture',kind:'shirt'}])).ok,true);
 await module.prepareAvatarFace('custom');assert.equal(calls.filter(url=>url==='/face/custom').length,2);
});
