import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {fallbackGameOwner,resolveGameOwner,showGameOwner} from '../epikblox-blank/public/game-owner76.js';
const script=(await readFile(new URL('../epikblox-blank/public/game-page-2017.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
const template=await readFile(new URL('../epikblox-blank/public/game-page-2017.html',import.meta.url),'utf8');
for(const state of ['unavailable','empty','active','compatibility'])test('server section remains visible when '+state,async()=>{
 const available=state!=='unavailable',active=state==='active'||state==='compatibility',compatibility=state==='compatibility';
 const dom=new JSDOM('<div id="Item"><h1>Crossroads</h1><img src="/map.webp"><a class="classic-play" href="/play/test/">Play</a><dl id="Summary"><dt>Author</dt><dd>Player</dd><dt>Description</dt><dd>Actual game</dd></dl></div><div id="game-rating" data-game="crossroads"></div>',{url:'https://epik.test/new/games/crossroads/',runScripts:'outside-only',pretendToBeVisual:true});
 Object.assign(dom.window,{showServerJoin:()=>{},fallbackGameOwner,showGameOwner,resolveGameOwner:(id,initial)=>resolveGameOwner(id,initial,dom.window.fetch)});
 dom.window.fetch=async url=>url.startsWith('/game-page')?new Response(template):Response.json(available?{maxPlayers:compatibility?null:20,...(compatibility?{joinMode:'game'}:{}),servers:active?[{id:'12345678-1234-1234-1234-123456789012',players:4,maxPlayers:compatibility?null:20,reserved:0,waiting:0,members:[]}]:[]}:{error:'Unavailable'},{status:available?200:503});
 try{dom.window.eval(script);await new Promise(r=>setImmediate(r));const page=dom.window.document.querySelector('#game-detail-page');assert(page);assert.equal(page.querySelector('#rbx-running-games').hidden,false);assert.equal(page.querySelectorAll('.rbx-game-server-item').length,active?1:0);assert.equal(page.textContent.includes('Max Players'),available&&!compatibility);assert.equal(page.querySelector('.classic-play').href,'https://epik.test/play/test/');if(compatibility){assert.equal(page.querySelector('.rbx-game-server-join').href,'https://epik.test/play/test/');assert.equal(page.querySelector('.rbx-game-server-join').textContent,'Join');assert.equal(page.querySelector('.rbx-game-status').textContent,'4 players');}if(state==='empty')assert.match(page.querySelector('#server-list-status').textContent,/No servers are running/);if(state==='unavailable')assert.match(page.querySelector('#server-list-status').textContent,/Could not load servers/);}finally{dom.window.close();}
});
