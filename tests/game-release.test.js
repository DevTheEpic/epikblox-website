import test from 'node:test';
import assert from 'node:assert/strict';
import {handleGameServers} from '../src/game-servers.js';
import {renderGameThumbnail,closeGameCamera,THUMBNAIL_VERSION} from '../src/game-thumbnail.js';
import {decodePNG} from '../src/clothing-png.js';
import {handleCommunityGames} from '../src/community-games.js';
import {memoryDB} from './helpers/memory-db.js';
import {socialPresentation} from '../src/social-presentation.js';
const server={id:'12345678-1234-1234-1234-123456789012',gameId:'crossroads',players:1,maxPlayers:20,reserved:0,waiting:0,members:[{playerId:4,name:'Player',email:'private@example.com'}],secret:'hidden'};
test('server directory accepts only validated public metadata and configured upstream',async()=>{
 let requested;const run=(url,data={servers:[server],maxPlayers:20})=>handleGameServers(new Request(url),{MULTIPLAYER_URL:'wss://multiplayer.example.com'},async url=>{requested=String(url);return Response.json(data);});
 const response=await run('https://epik.test/api/games/servers?game=crossroads');assert.equal(response.status,200);assert.equal(requested,'https://multiplayer.example.com/servers?game=crossroads');const data=await response.json();assert.equal(data.servers[0].members[0].name,'Player');assert(!JSON.stringify(data).includes('private'));assert(!JSON.stringify(data).includes('hidden'));
 assert.equal((await run('https://epik.test/api/games/servers?game=build:4')).status,400);
 assert.equal((await run('https://epik.test/api/games/servers?game=crossroads',{servers:[{...server,players:21}],maxPlayers:20})).status,503);
});
const part={id:'brick',name:'Wall',p:[0,3,0],s:[8,6,2],q:[0,0,0,1],shape:1,color:'#ee2233',surface:'studs'};
test('close thumbnails render actual geometry changes with bounded dimensions and near clipping',async()=>{
 const map={gameId:'community:4:1',spawns:[[0,1,15]],parts:[part]};assert(Math.hypot(...closeGameCamera(map).eye)<70);
 const a=await renderGameThumbnail(map,{width:160,height:90}),b=await renderGameThumbnail({...map,parts:[{...part,color:'#22ee33'}]},{width:160,height:90});assert.notDeepEqual(a,b);const image=await decodePNG(a);assert.equal(image.width,160);assert.equal(image.height,90);assert(image.pixels.some((n,i)=>i%4===0&&n>200));
 const clipped=await renderGameThumbnail(map,{width:160,height:90,camera:{eye:[0,3,1],target:[0,3,0]}});assert(clipped.length>100);
 await assert.rejects(renderGameThumbnail(map,{width:4000,height:4000}),/dimensions/);
});
test('community thumbnail keeps original upload and refreshes exactly for a new map revision',async()=>{
 const game={_id:'original',placeId:91,revision:1,name:'Map',creator:'Player',owner:4,thumbnail:'original-upload',world:{version:1,spawn:[0,1,15],parts:[part]}};
 const db=memoryDB({publishedGames:[game],counters:[{_id:'placeId',value:91}]}),request=()=>new Request('https://epik.test/api/community-games/91/thumbnail'),run=()=>handleCommunityGames(request(),{},(_,fn)=>fn(db));
 const first=await run();assert.equal(first.status,200);let saved=db.rows.publishedGames[0];assert.equal(saved.thumbnail,'original-upload');assert.equal(saved.thumbnailCameraVersion,THUMBNAIL_VERSION);const firstImage=saved.closeThumbnail;
 db.failWrite=(name)=>{if(name==='publishedGames')throw Error('Cached thumbnail must not write');};assert.equal((await run()).status,200);db.failWrite=null;
 saved.revision=2;saved.world.parts[0].color='#22ee33';await run();saved=db.rows.publishedGames[0];assert.equal(saved.closeThumbnailRevision,2);assert.notEqual(saved.closeThumbnail,firstImage);assert.equal(saved.thumbnail,'original-upload');
});
test('game-page presentation is available on the new UI and can be disabled independently',async()=>{
 const html=()=>new Response('<html><head></head></html>',{headers:{'content-type':'text/html'}});
 const game=new Request('https://epik.test/new/games/crossroads/');assert(!(await (await socialPresentation(game,html(),{multiplayerReady:false})).text()).includes('game-page-2017'));
 assert((await (await socialPresentation(game,html(),{multiplayerReady:true})).text()).includes('game-page-2017'));
 assert((await (await socialPresentation(new Request('https://epik.test/play/test/'),html())).text()).includes('game-loading-2017'));
});
test('a gallery of concurrent community maps renders every thumbnail without caching old images',async()=>{
 const games=Array.from({length:7},(_,i)=>({_id:'map-'+i,placeId:i+1,revision:1,name:'Map '+i,creator:'Player',owner:4,thumbnail:'old-image',world:{version:1,spawn:[0,1,15],parts:[{...part,color:i%2?'#22ee33':'#ee2233'}]}})),db=memoryDB({publishedGames:games});
 const replies=await Promise.all(games.map(game=>handleCommunityGames(new Request('https://epik.test/api/community-games/'+game.placeId+'/thumbnail'),{},(_,fn)=>fn(db))));
 assert(replies.every(r=>r.status===200));assert(db.rows.publishedGames.every(g=>g.closeThumbnailRevision===1));assert(db.rows.publishedGames.every(g=>g.thumbnail==='old-image'));
});

test('real surface atlas and cube-cross sky textures contribute to map thumbnails',async()=>{
 const {readFile}=await import('node:fs/promises');const {loadThumbnailTextures,sampleMapSky}=await import('../src/thumbnail-textures.js');
 const textures=await loadThumbnailTextures(p=>readFile(new URL('../epikblox-blank/public'+p,import.meta.url)));
 for(const direction of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]])assert(sampleMapSky(textures.day,direction,true).some(c=>c>40));
 const map={spawns:[[0,1,15]],parts:[{...part,surfaces:[3,3,3,3,3,3]}]},options={width:160,height:90};
 const textured=await renderGameThumbnail(map,{...options,textures}),plain=await renderGameThumbnail(map,options);assert.notDeepEqual(textured,plain);
 assert.notDeepEqual(sampleMapSky(textures.day,[0,0,1],true),sampleMapSky(textures.night,[0,0,1]));
});
