import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {gameBrowseWeight,rankedGameOrder,gamePage} from '../epikblox-blank/public/weighted-game-order.js';
import {renderProfileStats} from '../epikblox-blank/public/profile-stats.js';

test('game order is deterministic, online first, then votes and plays, with eight per page',()=>{
 const games=[{id:'new'},{id:'popular',likes:90,dislikes:10,plays:1000},{id:'poor',likes:0,dislikes:100,plays:0},{id:'online',online:1},{id:'busy',online:5}];
 const order=rankedGameOrder(games).map(g=>g.id);
 assert.deepEqual(order,['busy','online','popular','new','poor']);
 for(let i=0;i<20;i++)assert.deepEqual(rankedGameOrder([...games].reverse()).map(g=>g.id),order);
 assert(gameBrowseWeight({score:10,total:100,plays:5})>gameBrowseWeight({score:0,total:100,plays:5}));
 const items=Array.from({length:19},(_,i)=>i);assert.deepEqual(gamePage(items,2).items,[8,9,10,11,12,13,14,15]);
 assert.deepEqual(gamePage(items,99).items,[16,17,18]);assert.equal(gamePage(items,0).page,1);assert.deepEqual(gamePage([],3).items,[]);
 assert.equal(rankedGameOrder(games,g=>g,{alphabetical:true})[0].id,'busy');
});
test('both profile pages show the same totals and a compact score, and failures show unavailable',async()=>{
 for(const path of ['account','users']){
  const html=await readFile(new URL('../epikblox-blank/public/'+path+'/index.html',import.meta.url),'utf8'),dom=new JSDOM(html),page=dom.window.document;
  renderProfileStats(page,{kos:25,wipeouts:12,plays:9,friends:8,score:61});
  assert.equal(page.getElementById('profile-kos').textContent,'25');assert.equal(page.getElementById('profile-wipeouts').textContent,'12');
  assert.equal(page.getElementById('profile-score').textContent,'61/100');
  renderProfileStats(page,null);assert.equal(page.getElementById('profile-kos').textContent,'Unavailable');dom.window.close();
 }
});
