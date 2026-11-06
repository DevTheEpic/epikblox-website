import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {search125,searchInput125,playerPipeline125,gamePipeline125,mergeGamePage125,compareGames125} from '../src/search125.js';
import {installSearch125} from '../epikblox-blank/public/new/search125.js';

test('popular pages merge official and community games without duplicates or gaps',()=>{
 for(let officialCount=0;officialCount<=8;officialCount++){
  const official=Array.from({length:officialCount},(_,i)=>({key:'official-'+i,name:'Test '+i,visits:(i*19)%87,plays:i}));
  const community=Array.from({length:139},(_,i)=>({key:'community-'+i,name:'Test '+(i%7),visits:(i*37)%97,plays:i%5})).sort(compareGames125);
  const expected=[...official,...community].sort(compareGames125),actual=[];
  for(let page=1;page<=7;page++){
   const start=Math.max(0,(page-1)*24-officialCount);
   const rows=mergeGamePage125(official,community.slice(start,start+24+officialCount),page);
   assert.deepEqual(rows,expected.slice((page-1)*24,page*24));actual.push(...rows);
  }
  assert.deepEqual(actual,expected);
 }
});

test('queries escape regex characters and retain active-ban and bot visibility filters',()=>{
 const p=playerPipeline125('bustus',2);
 assert(p[0].$match.$and);assert(p[0].$match.$or);assert.equal(p[0].$match.usernameKey.$regex,'bustus');
 assert.deepEqual(p.find(x=>x.$lookup).$lookup.pipeline[0],{$match:{status:'accepted'}});
 assert.deepEqual(p.find(x=>x.$sort).$sort,{friends:-1,usernameKey:1,playerId:1});
 const g=gamePipeline125('a.*[b]',0,24);assert.equal(g[0].$match.name.$regex,'a\\.\\*\\[b\\]');
 assert.deepEqual(g.find(x=>x.$sort).$sort,{visits:-1,plays:-1,sortName:1,key:1});
 assert.throws(()=>searchInput125(new Request('https://epik.test/api/search?q=ok&gamesPage=-1')));
 assert.throws(()=>searchInput125(new Request('https://epik.test/api/search?q='+('a'.repeat(81)))));
});

test('empty/invalid search and unsupported methods never touch the database',async()=>{
 const noDB=()=>{throw Error('Unexpected database call');};
 assert.equal((await search125(new Request('https://epik.test/api/search?q=a'),noDB)).status,200);
 assert.equal((await search125(new Request('https://epik.test/api/search?q=ab&playersPage=1x'),noDB)).status,400);
 assert.equal((await search125(new Request('https://epik.test/api/search?q=ab',{method:'POST'}),noDB)).status,405);
 assert.equal((await search125(new Request('https://epik.test/api/search?q=ab'),()=>Promise.reject(Error('offline')))).status,503);
});

test('results expose only public identity and popularity metadata',async()=>{
 const db={collection(name){return {
  aggregate(){return {toArray:async()=>name==='users'?[{rows:[{username:'Test_User',playerId:7,friends:9,email:'private',friendTotal:[1],usernameKey:'test_user'}],total:[{count:30}]}]:[{rows:[{key:'community-8',name:'Terrian Test Popular',placeId:8,revision:1,visits:99,plays:4,ownerSecret:'private'}],total:[{count:1}]}]};},
  find(){return {toArray:async()=>[{_id:'terrian-test',visits:10,plays:2}]};}
 };}};
 const data=await (await search125(new Request('https://epik.test/api/search?q=test'),fn=>fn(db))).json();
 assert.equal(data.playersTotal,30);assert.equal(data.gamesTotal,2);assert.equal(data.games[0].visits,99);
 assert.equal(data.players[0].email,undefined);assert.equal(data.players[0].friendTotal,undefined);assert.equal(data.games[0].ownerSecret,undefined);
 assert.equal(data.players[0].url,'/new/users/7');assert.equal(data.games[0].url,'/new/games/8/terrian-test-popular');
});

test('header search submits to a page and does not issue searches while typing',()=>{
 const dom=new JSDOM('<form id="navbar-universal-search" action="/new/games"><input type="search"></form>',{url:'https://epik.test'});
 installSearch125(dom.window.document);installSearch125(dom.window.document);
 const form=dom.window.document.querySelector('form'),input=form.querySelector('input');
 input.value='test';input.dispatchEvent(new dom.window.Event('input'));
 assert.equal(form.getAttribute('action'),'/search/');assert.equal(form.method,'get');assert.equal(input.name,'q');
 assert.equal(dom.window.document.querySelector('.epik-search-results'),null);assert.equal(input.hasAttribute('aria-expanded'),false);
 dom.window.close();
});
