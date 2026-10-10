import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import {installGameCursor,GAME_CURSORS} from '../epikblox-blank/public/game-cursor.js';
import {createMapLoadingView} from '../epikblox-blank/public/map-loading-view.js';
import {communityGameCard} from '../epikblox-blank/public/pages/community-game-card.js';
import {communityGamePage} from '../src/community-game-page.js';
import {handleGameRatings,handleRatingSummaries} from '../src/game-ratings.js';
import {watchGameActivity} from '../epikblox-blank/public/game-activity.js';
import {triangleOutline} from '../epikblox-blank/public/preview-triangle.js';
import {cleanTemplateClothing} from '../epikblox-blank/public/clothing-template.js';
import {decodePNG} from '../src/clothing-png.js';
import {memoryDatabase} from './helpers/memory-database.js';

test('the selected native cursor covers chat, buttons and text with the image center as hotspot',()=>{
 const dom=new JSDOM('<head></head><body><button>Chat</button><input><p>Text</p></body>'),page=dom.window.document,cursor=installGameCursor(page);
 assert.equal(page.documentElement.style.getPropertyValue('--epik-game-cursor'),GAME_CURSORS.arrow);
 const rule=page.styleSheets[0].cssRules[0];
 assert.ok(rule.selectorText.includes('html.epik-game-cursor *'));assert.equal(rule.style.getPropertyPriority('cursor'),'important');
 for(const value of [GAME_CURSORS.arrow,GAME_CURSORS.gun,GAME_CURSORS.wait])assert.match(value,/40 40,/);
 cursor.set('gun');assert.equal(page.documentElement.style.getPropertyValue('--epik-game-cursor'),GAME_CURSORS.gun);
 cursor.set('wait');assert.equal(page.documentElement.style.getPropertyValue('--epik-game-cursor'),GAME_CURSORS.wait);
 cursor.dispose();assert.equal(page.styleSheets.length,0);assert.equal(page.documentElement.classList.contains('epik-game-cursor'),false);dom.window.close();
});

test('the overhead loading view progressively displays real map parts and fits wide and narrow screens',()=>{
 const scene=new T.Scene(),q=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),.8).toArray();
 const map={parts:[{p:[0,0,0],s:[200,2,100],q:[0,0,0,1],shape:1,color:'#888888'},
  {p:[70,20,30],s:[40,35,40],q,shape:2,color:'#cc1122'},
  {p:[5000,0,0],s:[20,20,20],q:[0,0,0,1],shape:1,color:'#ffffff',alpha:0}]};
 const view=createMapLoadingView(scene,map),root=scene.children[0],visible=()=>root.children.reduce((sum,mesh)=>sum+mesh.count,0);
 assert.equal(visible(),0);view.reveal(1);assert.equal(visible(),1);view.reveal(3);assert.equal(visible(),2);
 const cylinder=root.children[2],matrix=new T.Matrix4();cylinder.getMatrixAt(0,matrix);assert.deepEqual(new T.Vector3().setFromMatrixPosition(matrix).toArray(),[70,20,30]);
 for(const aspect of [.55,16/9]){
  view.resize(aspect);view.camera.updateMatrixWorld();assert.ok(view.camera.getWorldDirection(new T.Vector3()).y<-.99);
  for(const part of map.parts.slice(0,2))for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
   const point=new T.Vector3(x,y,z).multiply(new T.Vector3().fromArray(part.s)).applyQuaternion(new T.Quaternion().fromArray(part.q)).add(new T.Vector3().fromArray(part.p)).project(view.camera);
   assert.ok(Math.abs(point.x)<1&&Math.abs(point.y)<1&&point.z<1,'map must remain in the overhead camera');
  }
 }
 view.finish();view.finish();assert.equal(scene.children.length,0);
});

test('community cards and full pages show matching previews, profiles, descriptions and ratings safely',()=>{
 const game={name:'<script>bad</script>',creator:'A & B',creatorId:22,ratingId:'community-7',url:'/games/7/test',playURL:'/play/community/7/test',thumbnail:'/api/community-games/7/thumbnail'};
 const dom=new JSDOM('<body></body>'),card=communityGameCard(game,dom.window.document);dom.window.document.body.append(card);
 assert.equal(card.querySelector('img').width,160);assert.equal(card.querySelector('img').height,100);assert.equal(card.querySelector('.GameName').textContent,game.name);
 assert.equal(card.querySelector('script'),null);assert.equal(card.querySelector('[data-player-count]').dataset.playerCount,'community-7');assert.equal(card.querySelector('[data-rating-summary]').dataset.ratingSummary,'community-7');assert.equal(card.querySelector('a[href="/users/22"]').textContent,'A & B');
 const page=new JSDOM(communityGamePage(game)).window.document;
 assert.equal(page.querySelector('h1').textContent,game.name);assert.equal(page.querySelector('#Thumbnail_Place img').width,420);assert.equal(page.querySelector('#Summary a').getAttribute('href'),'/users/22');assert.match(page.querySelector('#Summary').textContent,/No description\./);assert.equal(page.querySelector('#game-rating').dataset.game,'community-7');
 for(const id of ['like','dislike','remove-vote','rating-retry','like-count','dislike-count','rating-faces','rating-login'])assert.ok(page.getElementById(id));
 assert.equal(page.querySelectorAll('script:not([src])').length,0);dom.window.close();page.defaultView.close();
});

test('community ratings persist across republishing and reject nonexistent games and signed-out votes',async()=>{
 const db=memoryDatabase({publishedGames:[{_id:'game',placeId:7,revision:1}]}),use=(_,cb)=>cb(db),user={_id:'user1'};
 const req=(id,vote)=>new Request('https://epik.test/api/games/'+id+'/rating',{method:vote===undefined?'GET':'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},...(vote===undefined?{}:{body:JSON.stringify({vote})})});
 const request=vote=>handleGameRatings(req('community-7',vote),{},async()=>user,use);
 assert.equal((await (await request(1)).json()).likes,1);assert.equal((await (await request(1)).json()).total,1);
 db.rows.publishedGames[0].revision=2;assert.equal((await (await request()).json()).myVote,1);
 const changed=await (await request(-1)).json();assert.equal(changed.likes,0);assert.equal(changed.dislikes,1);
 const summaries=await (await handleRatingSummaries(new Request('https://epik.test/api/games/ratings'),{},use)).json();assert.deepEqual(summaries.games.find(g=>g.id==='community-7'),{id:'community-7',score:0,total:1,plays:0});
 assert.equal((await (await request(0)).json()).total,0);
 assert.equal((await handleGameRatings(req('community-8',1),{},async()=>user,use)).status,404);
 assert.equal((await handleGameRatings(req('community-7',1),{},async()=>null,use)).status,401);assert.equal(db.rows.game_ratings.length,1);
});

test('live player counts combine community revisions and correctly show an empty community game',()=>{
 const dom=new JSDOM('<p data-player-count="community-7"></p><p data-player-count="community-8"></p><p data-player-count="crossroads"></p>',{pretendToBeVisual:true});let source;
 class Source {constructor(){source=this;}close(){this.closed=true;}}
 const stop=watchGameActivity({document:dom.window.document,EventSource:Source});
 source.onmessage({data:JSON.stringify({games:[{id:'community:7:1',players:2},{id:'community:7:2',players:3},{id:'crossroads',players:1}]})});
 assert.deepEqual([...dom.window.document.querySelectorAll('p')].map(n=>n.textContent),['5 active players','0 active players','1 active player']);stop();assert.equal(source.closed,true);dom.window.close();
});

test('overlapping software preview triangles cover shared edges in either winding',()=>{
 const triangles=[[{x:0,y:0},{x:100,y:0},{x:100,y:100}],[{x:0,y:0},{x:100,y:100},{x:0,y:100}]];
 const inside=(point,polygon)=>{const values=polygon.map((p,i)=>{const q=polygon[(i+1)%polygon.length];return (q.x-p.x)*(point.y-p.y)-(q.y-p.y)*(point.x-p.x);});return values.every(n=>n>0)||values.every(n=>n<0);};
 for(const triangle of triangles)for(const points of [triangle,[...triangle].reverse()]){
  const outline=triangleOutline(points);for(const p of points)assert.ok(inside(p,outline));assert.ok(inside({x:50,y:50},outline));
 }
});

test('known guide-shaped holes are repaired without changing deliberate artwork or other transparency',async()=>{
 const reference=await decodePNG(new Uint8Array(await readFile(new URL('../epikblox-blank/public/assets/clothing/shirt-template.png',import.meta.url))));
 const pixels=new Uint8ClampedArray(reference.pixels.length),holes=[];
 for(let y=74;y<202;y++)for(let x=231;x<359;x++)pixels.set([28,34,40,255],(y*585+x)*4);
 const bg=(77*585+234)*4,level=(reference.pixels[bg]+reference.pixels[bg+1]+reference.pixels[bg+2])/3;
 for(let y=76;y<200;y++)for(let x=233;x<357;x++){const i=(y*585+x)*4,p=reference.pixels;if(p[i+3]>220&&Math.abs((p[i]+p[i+1]+p[i+2])/3-level)>45){holes.push(i);pixels[i+3]=0;}}
 assert.ok(holes.length>20);const art=(80*585+240)*4;pixels.set([250,40,25,255],art);const skin=(90*585+250)*4;pixels[skin+3]=0;
 assert.ok(cleanTemplateClothing(pixels,reference.pixels)>20);for(const i of holes)assert.equal(pixels[i+3],255);
 assert.deepEqual([...pixels.slice(art,art+4)],[250,40,25,255]);assert.equal(pixels[skin+3],0);assert.equal(pixels[3],0);
 const clean=pixels.slice();assert.equal(cleanTemplateClothing(pixels,reference.pixels),0);assert.deepEqual(pixels,clean);
});
