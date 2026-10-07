import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {gameBrowseWeight,weightedGameOrder} from '../epikblox-blank/public/weighted-game-order.js';
import {renderProfileStats} from '../epikblox-blank/public/profile-stats.js';

test('weighted browsing favors ratings and unique players while retaining every new game',()=>{
 const games=[{id:'new'},{id:'popular',score:10,total:100,plays:1000},{id:'poor',score:0,total:100,plays:0}];
 assert(gameBrowseWeight(games[1])>gameBrowseWeight(games[0]));assert(gameBrowseWeight(games[0])>gameBrowseWeight(games[2]));
 const first=new Map(games.map(g=>[g.id,0]));let seed=917;
 const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
 for(let i=0;i<12000;i++){const sorted=weightedGameOrder(games,g=>g,random);assert.equal(new Set(sorted).size,3);first.set(sorted[0].id,first.get(sorted[0].id)+1);}
 assert(first.get('popular')>first.get('new')*2);assert(first.get('new')>first.get('poor'));
 assert.deepEqual(games.map(g=>g.id),['new','popular','poor']);
 assert(Number.isFinite(gameBrowseWeight({score:NaN,total:-1,plays:Infinity})));
 assert.equal(weightedGameOrder(games,g=>g,()=>0).length,3);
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
