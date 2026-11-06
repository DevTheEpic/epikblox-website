import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {memoryDB} from './helpers/memory-db.js';
import {handleGameOwner,normalizeBuiltinOwnerHTML} from '../src/game-owner76.js';
import {handleCommunityGames} from '../src/community-games.js';
import {GAMES,gameById} from '../epikblox-blank/public/game-definitions.js';
import {fallbackGameOwner,resolveGameOwner,showGameOwner} from '../epikblox-blank/public/game-owner76.js';
const read=name=>fs.readFile(new URL('../'+name,import.meta.url),'utf8');
const loader=(await read('epikblox-blank/public/game-loading-2017.js')).replace(/^import[^\n]+\n/gm,'');
const details=(await read('epikblox-blank/public/game-page-2017.js')).replace(/^import[^\n]+\n/gm,'');
const template=await read('epikblox-blank/public/game-page-2017.html');
const iconScript=await read('qa/base/site-icons.js');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function database(){return memoryDB({users:[{_id:'b',username:'Bustus',usernameKey:'bustus',playerId:4},{_id:'c',username:'RealBuilder',usernameKey:'realbuilder',playerId:8}],publishedGames:[{_id:'place-a',id:'place-a',placeId:10,name:'My Place',owner:8,creator:'OldName',revision:1,world:{parts:[]}},{_id:'place-b',id:'place-b',placeId:11,name:'Missing Owner',owner:99,creator:'Test',revision:1,world:{parts:[]}}],counters:[{_id:'published-place-ids-v1',ready:true,value:11}]});}
const request=game=>new Request('https://epik.test/api/games/owner?game='+encodeURIComponent(game));
test('every built-in map uses the same Bustus account as its loading screen',async()=>{
 const db=database();db.failWrite=()=>assert.fail('Owner lookup must never write');
 for(const id of Object.keys(GAMES)){
  const response=await handleGameOwner(request(id),{},(_env,fn)=>fn(db));assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{creator:'Bustus',creatorId:4});assert.equal(response.headers.get('cache-control'),'no-store');
  const original=await read('qa/base/games/'+id+'/index.html');const corrected=normalizeBuiltinOwnerHTML(original,'/new/games/'+id+'/');
  if(/<dt>Author<\/dt>/.test(original)){const doc=new JSDOM(corrected).window.document;const author=[...doc.querySelectorAll('dt')].find(e=>e.textContent==='Author').nextElementSibling;assert.equal(author.textContent,'Bustus');assert.equal(author.querySelector('a').getAttribute('href'),'/new/users/4');}
 }
});
test('community ownership matches the page metadata, including deleted owners, without writes',async()=>{
 const db=database();db.failWrite=()=>assert.fail('Owner reads must not change published games');const use=(_env,fn)=>fn(db);
 for(const id of [10,11]){
  const owner=await (await handleGameOwner(request('community-'+id),{},use)).json();
  const metadata=await (await handleCommunityGames(new Request('https://epik.test/api/community-games/'+id),{},use)).json();
  assert.equal(owner.creator,metadata.creator);assert.equal(owner.creatorId,metadata.creatorId);
  assert.equal(owner.creator,id===10?'RealBuilder':'Bustus');
 }
 assert.equal(db.rows.publishedGames[0].creator,'OldName');assert.equal(db.rows.publishedGames[1].owner,99);
});
test('owner endpoint rejects unknown games and methods before accessing the database',async()=>{
 const fail=()=>assert.fail('Unexpected database access');
 assert.equal((await handleGameOwner(request('../unknown'),{},fail)).status,404);
 assert.equal((await handleGameOwner(new Request(request('crossroads'),{method:'POST'}),{},fail)).status,405);
});
test('page and loader display identical live owners and profile links for built-in and community games',async()=>{
 const db=database();
 for(const id of ['crossroads','community-10','community-11']){
  const fetcher=async path=>path.startsWith('/api/games/owner')?handleGameOwner(new Request('https://epik.test'+path),{},(_env,fn)=>fn(db)):path.startsWith('/game-page')?new Response(template):path.startsWith('/api/community-games')?Response.json({gameId:'community:10:1'}):Response.json({maxPlayers:20,servers:[]});
  const common={fallbackGameOwner,resolveGameOwner:(key,initial)=>resolveGameOwner(key,initial,fetcher),showGameOwner,gameById,showServerJoin:()=>{},fetch:fetcher};
  const dom=new JSDOM('<div id="Item"><h1>Game</h1><img src="/map.png"><a class="classic-play" href="/play/test/">Play</a><dl id="Summary"><dt>Author</dt><dd><a href="/users/1">Test</a></dd></dl></div><div id="game-rating" data-game="'+id+'"></div>',{url:'https://epik.test/new/games/crossroads/',runScripts:'outside-only',pretendToBeVisual:true});
  const loading=new JSDOM('<body '+(id.startsWith('community-')?'data-community="'+id.slice(10)+'"':'data-game="crossroads"')+'><div id="classic-loading-panel"></div><a id="classic-loading-exit" href="/games/">Cancel</a>',{url:'https://epik.test/play/test/',runScripts:'outside-only'});
  try{
   Object.assign(dom.window,common);Object.assign(loading.window,common);dom.window.eval(details);loading.window.eval(loader);await settle();await settle();
   const expected=id==='community-10'?'RealBuilder':'Bustus',link=dom.window.document.querySelector('.game-creator a');
   assert.equal(link.textContent,expected);assert.equal(link.getAttribute('href'),'/new/users/'+(id==='community-10'?8:4));
   assert.equal(loading.window.document.querySelector('.loading-place-byline').textContent,'By '+expected);
  }finally{dom.window.close();loading.window.close();}
 }
});
test('failed owner lookups keep a consistent safe fallback',async()=>{
 for(const fetcher of [async()=>{throw Error('offline');},async()=>new Response('fail',{status:503}),async()=>Response.json({creator:''})])assert.deepEqual(await resolveGameOwner('crossroads',fallbackGameOwner(),fetcher),{creator:'Bustus',creatorId:4});
 const dom=new JSDOM('<span></span>',{url:'https://epik.test/'});const element=dom.window.document.querySelector('span');showGameOwner(element,{creator:'<img src=x onerror=alert(1)>',creatorId:null});assert.equal(element.querySelector('img'),null);dom.window.close();
});
test('the real icon decorator cannot create a second cancel X, regardless of script order',async()=>{
 for(const first of [true,false]){
  const dom=new JSDOM('<body><div id="classic-loading-panel"></div><a id="classic-loading-exit" href="/games/">Cancel</a>',{url:'https://epik.test/play/test/',runScripts:'outside-only'});
  Object.assign(dom.window,{gameById,fallbackGameOwner,resolveGameOwner:async(_key,owner)=>owner});
  try{
   if(first)dom.window.eval(iconScript);dom.window.eval(loader);if(!first)dom.window.eval(iconScript);await settle();
   const exit=dom.window.document.getElementById('classic-loading-exit');assert.equal(exit.textContent,'×');assert.equal(exit.classList.contains('with-control-icon'),false);assert.equal(exit.hasAttribute('data-control-icon'),false);assert.equal(exit.getAttribute('href'),'/games/');assert.equal(exit.getAttribute('aria-label'),'Cancel joining game');
  }finally{dom.window.close();}
 }
});
