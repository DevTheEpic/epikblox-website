import test from 'node:test';import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {search115,rankedGames115} from '../src/search115.js';
import {installSearch115} from '../web115/search.js';
test('shared search keeps players before games, uses real portrait URLs and preserves visibility handlers',async()=>{
 const paths=[];const response=await search115(new Request('https://epik.test/api/search?q=te'),async r=>{paths.push(new URL(r.url).pathname);return Response.json(r.url.includes('/members')?{members:[{playerId:7,username:'Test_7',email:'private'}]}:{games:[{name:'Test place',gameId:'community:5:2',url:'/games/5/test',placeId:5}]});});
 const data=await response.json();assert.equal(data.players[0].username,'Test_7');assert.match(data.players[0].headshot,/view=headshot&format=png$/);assert.equal(data.players[0].email,undefined);assert.equal(data.games.length,3);assert.deepEqual(paths,['/api/members','/api/community-games']);
});
test('empty input never lists all users; punctuation cannot become a member regex; partial failures are explicit',async()=>{
 let calls=0;assert.deepEqual(await (await search115(new Request('https://epik.test/api/search?q=a'),async()=>{calls++;})).json(),{players:[],games:[]});assert.equal(calls,0);
 const data=await (await search115(new Request('https://epik.test/api/search?q=a.*'),async()=>{calls++;return new Response('',{status:503});})).json();assert.equal(calls,1);assert.equal(data.partial,true);
 assert.equal((await search115(new Request('https://epik.test/api/search',{method:'POST'}),()=>{})).status,405);
});
test('game ranking favors exact, then prefix, then substring matches',()=>assert.deepEqual(rankedGames115([{name:'Other test'},{name:'Testing'},{name:'Test'}],'test').map(g=>g.name),['Test','Testing','Other test']));
test('search DOM escapes names, renders player headshots first and dismisses with Escape',async()=>{
 const dom=new JSDOM('<form id="navbar-universal-search"><input type="search"></form>',{url:'https://epik.test'}),win=dom.window;win.fetch=async()=>({ok:true,json:async()=>({players:[{username:'<img onerror=x>',headshot:'/api/avatar-image?user=test',url:'/users/1'}],games:[{name:'Test',url:'/games/test'}]})});
 installSearch115(win.document,win);const input=win.document.querySelector('input');input.value='test';input.dispatchEvent(new win.Event('input'));win.document.querySelector('form').dispatchEvent(new win.Event('submit',{cancelable:true}));await new Promise(r=>setTimeout(r,5));
 const panel=win.document.querySelector('.epik-search-results');assert.equal(panel.hidden,false);assert.deepEqual([...panel.querySelectorAll('h3')].map(e=>e.textContent),['Players','Games']);assert.equal(panel.querySelectorAll('img').length,1);assert.equal(panel.querySelector('a').textContent,'<img onerror=x>');input.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));assert.equal(panel.hidden,true);dom.window.close();
});
