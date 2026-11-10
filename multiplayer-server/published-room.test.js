import assert from 'node:assert/strict';
import test from 'node:test';
import {memoryDatabase} from '../tests/helpers/memory-database.js';
import {handleBuild} from '../src/build.js';
import {PAGE_TYPE,readPagedRoom,storeWorld} from '../src/world-pages.js';
import {signModerationRequest} from './moderation-auth.js';
import {fetchPublishedRoom,fetchPreviewRoom} from './published-room.js';

const origin='http://127.0.0.1',secret='signed-room-pages-test-secret-'.repeat(2);
const previewId='a05f5caa-a686-4273-85c7-7bd42e46a59f';
const meta=['meta',{version:1,spawn:[0,0,0]}];

test('signed room readers stream immutable versions and previews and preserve legacy JSON access',async t=>{
  const db=memoryDatabase();
  const scene=[
    {id:'workspace',class:'Workspace',parent:null,properties:[]},
    {id:'brick',class:'Part',parent:'workspace',properties:[]},
    {id:'storage',class:'ServerStorage',parent:null,properties:[]},
    {id:'stored',class:'Part',parent:'storage',properties:[]},
    {id:'code',class:'Script',parent:'storage',properties:[['string','Source','print("private room fixture")']]}
  ];
  for(let i=0;i<2000;i++)scene.push({id:'folder'+i,class:'Folder',parent:'workspace',properties:[]});
  const world={version:1,spawn:[0,1,0],parts:[{id:'live'},{id:'legacy-stored'}],classicPartRefs:['brick','stored'],classicPlace:{version:1,images:{},objects:scene}};
  const stored=await storeWorld(db,world);
  assert.equal(stored.worldStorage,1);
  const head={_id:'draft',id:'draft',placeId:7,name:'Current',owner:1,revision:3,versioned:true,world:{version:1,parts:[]}};
  await db.collection('publishedGames').insertOne(head);
  await db.collection('publishedPlaceVersions').insertOne({...head,_id:'7:2',revision:2,name:'Original',world:stored});
  await db.collection('privateBuildGames').insertOne({_id:'draft',id:'draft',owner:1});
  await db.collection('studioPlayTests').insertOne({_id:1,id:previewId,draftId:'draft',name:'Preview',expiresAt:new Date(Date.now()+60000),world:stored});
  const serve=req=>handleBuild(req,{MULTIPLAYER_SECRET:secret},()=>null,(_env,fn)=>fn(db));
  t.mock.method(globalThis,'fetch',(url,opts)=>serve(new Request(url,opts)));
  const room=await fetchPublishedRoom(origin,secret,'community:7:2');
  assert.equal(room.name,'Original');
  assert.deepEqual(room.world.parts,[{id:'live'}]);
  assert.deepEqual(room.world.classicPartRefs,['brick']);
  assert.deepEqual(room.world.classicPlace.objects,scene);
  const preview=await fetchPreviewRoom(origin,secret,'preview:'+previewId,1);
  assert.deepEqual(preview.world,world);
  const check=await fetchPreviewRoom(origin,secret,'preview:'+previewId,1,true);
  assert.equal(check.world,undefined);
  await assert.rejects(fetchPreviewRoom(origin,secret,'preview:'+previewId,2),{status:404});
  await assert.rejects(fetchPublishedRoom(origin,secret,'community:7:1'),{status:404});
  await assert.rejects(fetchPublishedRoom(origin,'wrong-signing-key'.repeat(3),'community:7:2'),{status:403});
  const body=JSON.stringify({placeId:7,revision:2});
  for(const [purpose,expected] of [['preview-room',403],['published-room',200]]){
    const headers=await signModerationRequest(secret,body,purpose);
    const response=await serve(new Request(origin+'/api/build/internal/publication',{method:'POST',headers,body}));
    assert.equal(response.status,expected);
    if(expected===200){
      assert.match(response.headers.get('content-type'),/application\/json/);
      assert.deepEqual(await response.json(),room);
    }
  }
});

test('room reader accepts legacy JSON servers, rejects incorrect versions and incomplete pages',async t=>{
  let payload={gameId:'community:1:2',world:{version:1,parts:[]}};
  t.mock.method(globalThis,'fetch',async()=>Response.json(payload));
  assert.deepEqual(await fetchPublishedRoom(origin,secret,'community:1:2'),payload);
  payload={...payload,gameId:'community:1:1'};
  await assert.rejects(fetchPublishedRoom(origin,secret,'community:1:2'),/Invalid game version/);
  const response=(header,extra=[])=>new Response([['response',header],meta,...extra].map(JSON.stringify).join('\n'),{headers:{'Content-Type':PAGE_TYPE}});
  await assert.rejects(readPagedRoom(response({field:'world',payload:{},pages:2})),/Incomplete place response/);
  await assert.rejects(readPagedRoom(response({field:'map',payload:{}})),/Invalid game room header/);
  await assert.rejects(readPagedRoom(response({field:'world',payload:{}},[['parts',new Array(1025).fill({})]])),/oversized place page/);
});
