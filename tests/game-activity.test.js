import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createPlayerActivity} from '../multiplayer-server/player-activity.js';
import {watchGameActivity,ratingFace,renderRating} from '../epikblox-blank/public/game-activity.js';
import {handleGameActivity} from '../src/game-activity.js';
import {handleRatingSummaries} from '../src/game-ratings.js';
import {GAMES} from '../epikblox-blank/public/game-definitions.js';
import {memoryDatabase} from './helpers/memory-database.js';
test('activity streams authenticated connections and excludes players in reconnect grace',()=>{
 const players=new Map(),feed=createPlayerActivity({gameIds:['crossroads','doomspire'],players,isOpen:socket=>socket.open,now:()=>1});
 const response=new EventEmitter(),chunks=[];Object.assign(response,{writeHead:status=>assert.equal(status,200),write:text=>chunks.push(text),end(){this.ended=true;},destroy(){this.destroyed=true;}});
 feed.subscribe(response);const latest=()=>JSON.parse(chunks.at(-1).slice(6));assert.deepEqual(latest().games,[{id:'crossroads',players:0},{id:'doomspire',players:0}]);
 const player={socket:{open:true},room:{id:'doomspire'}};players.set('a',player);feed.publish();assert.equal(latest().games[1].players,1);
 const length=chunks.length;feed.publish();assert.equal(chunks.length,length);
 player.socket.open=false;feed.publish();assert.equal(latest().games[1].players,0);
 player.socket.open=true;player.room.id='crossroads';feed.publish();assert.equal(latest().games[0].players,1);
 response.emit('close');players.delete('a');feed.publish();assert.equal(latest().games[0].players,1,'closed streams must stop receiving updates');
});
test('browser updates every count, shows unavailable on failure, and reconnects after hiding',()=>{
 const nodes=[{dataset:{playerCount:'crossroads'}},{dataset:{playerCount:'doomspire'}}],listeners=new Map(),sources=[];
 const page={hidden:false,querySelectorAll:()=>nodes,addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:type=>listeners.delete(type)};
 class Source{constructor(url){assert.equal(url,'/api/games/live');sources.push(this);}close(){this.closed=true;}}
 const stop=watchGameActivity({document:page,EventSource:Source});sources[0].onmessage({data:JSON.stringify({games:[{id:'crossroads',players:1},{id:'doomspire',players:4}]})});assert.equal(nodes[0].textContent,'1 active player');assert.equal(nodes[1].textContent,'4 active players');
 sources[0].onmessage({data:JSON.stringify({games:[{id:'crossroads',players:0},{id:'doomspire',players:0}]})});assert.equal(nodes[0].textContent,'0 active players');assert.equal(nodes[1].textContent,'0 active players');
 sources[0].onerror();assert.equal(nodes[0].textContent,'Player count unavailable');page.hidden=true;listeners.get('visibilitychange')();assert(sources[0].closed);page.hidden=false;listeners.get('visibilitychange')();assert.equal(sources.length,2);stop();assert(sources[1].closed);assert.equal(listeners.size,0);
});
test('one classic face accompanies each rating, including unrated and zero',()=>{
 const page={createElement:tag=>({tag})};let nodes;const node={replaceChildren:(...values)=>nodes=values};
 for(const score of [null,0,4,6,7,10]){renderRating(node,score,{document:page});assert.equal(nodes.filter(n=>n?.tag==='img').length,1);assert.equal(nodes[2].textContent,score===null?'Not rated yet':score+'/10');}
 assert.equal(ratingFace(0),'sad');assert.equal(ratingFace(6),'neutral');assert.equal(ratingFace(7),'happy');
});
test('worker forwards activity as a stream and leaves it alive after response headers',async()=>{
 let controller,signal;const stream=new ReadableStream({start(value){controller=value;}});
 const response=await handleGameActivity(new Request('https://site.test/api/games/live'),{MULTIPLAYER_URL:'wss://game.test/?ignored=yes'},async(url,options)=>{assert.equal(String(url),'https://game.test/activity');assert.equal(options.redirect,'manual');signal=options.signal;return new Response(stream,{headers:{'Content-Type':'text/event-stream'}});});
 const reader=response.body.getReader();controller.enqueue(new TextEncoder().encode('data: {"games":[]}\n\n'));assert.equal(new TextDecoder().decode((await reader.read()).value),'data: {"games":[]}\n\n');assert.equal(signal.aborted,false);await reader.cancel();
 const failed=await handleGameActivity(new Request('https://site.test/api/games/live'),{MULTIPLAYER_URL:'wss://game.test'},async()=>new Response('bad',{status:503}));assert.equal(failed.status,503);
});
test('rating summaries count real votes once, cover every game, and expose no account data',async()=>{
 const db=memoryDatabase({gameStats:[{_id:'crossroads',plays:9}],game_ratings:[{_id:'a',gameId:'crossroads',vote:1},{_id:'b',gameId:'crossroads',vote:-1},{_id:'c',gameId:'crossroads',vote:0},{_id:'d',gameId:'doomspire',vote:-1}]});
 const response=await handleRatingSummaries(new Request('https://site.test/api/games/ratings'),{},async(_,callback)=>callback(db));assert.equal(response.status,200);const data=await response.json();assert.equal(data.games.length,Object.keys(GAMES).length);assert.deepEqual(data.games.find(g=>g.id==='crossroads'),{id:'crossroads',likes:1,dislikes:1,score:5,total:2,plays:9});assert.equal(data.games.find(g=>g.id==='doomspire').score,0);assert.equal(data.games.find(g=>g.id==='fencing').score,null);assert.equal(data.games.find(g=>g.id==='fencing').plays,0);assert(!JSON.stringify(data).includes('_id'));
});
