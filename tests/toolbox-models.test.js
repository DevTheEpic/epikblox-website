import test from 'node:test';
import assert from 'node:assert/strict';
import {handleToolboxModels} from '../src/toolbox-models.js';
import {POLICY_VERSION} from '../src/community-policy.js';
import {memoryDatabase} from './helpers/memory-database.js';

const actor = {playerId:42, username:'Creator', policyAcceptance:{version:POLICY_VERSION}};
const address = 'https://epikblox.test';
const item = (id,parent,type,properties=[]) => ({id,parent,class:type,properties});
const scene = {version:1, images:{}, objects:[
  item('kit',null,'Model',[['string','Name','Bridge']]),
  item('nested','kit','Folder'), item('base','nested','Part',[['bool','Anchored',true]]),
  item('top','kit','Part'), item('joint','base','Snap',[['Ref','Part0','base'],['Ref','Part1','top']]),
  item('behavior','kit','Script',[['ProtectedString','Source','print("hello")']]),
  item('client','kit','LocalScript',[['string','Source','print("client")']])
]};
function request(db, method, suffix='', data, user=actor, origin=address) {
  const options = {method, headers:{origin,'content-type':'application/json'}};
  if (data !== undefined) options.body = typeof data === 'string' ? data : JSON.stringify(data);
  return handleToolboxModels(new Request(address+'/api/toolbox/models'+suffix, options), {},
    async () => user, (_,run) => run(db));
}

test('shared model preserves nested children, properties, joint references and scripts for other creators', async () => {
  const db = memoryDatabase();
  const response = await request(db, 'POST','',{name:'Bridge', scene, creator:'Spoofed'});
  assert.equal(response.status,201);
  const saved = await response.json();
  assert.equal(saved.creator,'Creator');
  assert.equal(saved.scripts,2);
  assert.equal(saved.objects,7);
  assert.match(saved.id,/^[a-f0-9]{24}$/);
  const repeated = await request(db,'POST','',{name:'Bridge',scene});
  assert.equal(repeated.status,200);
  assert.deepEqual(await repeated.json(), saved);
  assert.equal(db.rows.toolboxUsage[0].count,1);
  const reopened = memoryDatabase(db.rows);
  const browse = await (await request(reopened,'GET','',undefined,null)).json();
  assert.deepEqual(browse, {models:[saved],next:null});
  const copy = await (await request(reopened,'GET','/'+saved.id,undefined,{playerId:7})).json();
  assert.deepEqual(copy.scene,scene);
  assert.equal('owner' in copy,false);
  assert.equal((await request(reopened,'PUT','/'+saved.id,{})).status,405);
  assert.equal((await request(reopened,'DELETE','/'+saved.id)).status,405);
  assert.equal((await request(reopened,'HEAD','/'+saved.id)).body,null);
});

test('sharing enforces account, origin, policy, size, schema, containment and asset validation', async () => {
  const db=memoryDatabase();
  const submit = value => request(db,'POST','',{name:'Model',scene:value});
  assert.equal((await request(db,'POST','',{name:'Model',scene},null)).status,401);
  assert.equal((await request(db,'POST','',{name:'Model',scene},actor,'https://other.test')).status,403);
  assert.equal((await request(db,'POST','',{name:'Model',scene},{...actor,policyAcceptance:null})).status,403);
  assert.equal((await request(db,'POST','',' '.repeat(2*1024*1024+1))).status,413);
  const invalid = [
    [[item('second',null,'Model')], /inside/],
    [[item('x','orphan','Part')], /parent/],
    [[item('x','kit','Timer')], /Unsupported.*Timer/],
    [[item('x','kit','ObjectValue',[['Ref','Value','outside']])], /missing/],
    [[item('x','kit','ObjectValue',[['Ref','Value','EpikToolboxWorkspace']])], /inside/],
    [[item('x','kit','ObjectValue',[['Ref','Value','behavior']]),item('dup','kit','ServerStorage')], /parent/],
    [[item('x','base','Decal',[['Content','Texture',{url:'epikbloxassetid://12345'}]])], /missing Epikblox asset/]
  ];
  for (const [extra,reason] of invalid) {
    const res=await submit({...scene,objects:[...scene.objects,...extra]});
    assert.equal(res.status,400);
    assert.match((await res.json()).error,reason);
  }
  assert.equal((await submit({...scene,objects:Array(2001).fill(scene.objects[0])})).status,400);
  assert.equal(db.rows.toolboxModels?.length || 0,0);
});

test('public browsing is paginated and storage allowances roll back failed uploads',async()=>{
  const db=memoryDatabase();
  for(let i=0;i<23;i++){
    const res=await request(db,'POST','',{name:'M'+i,scene});
    assert.equal(res.status,201);
  }
  const first=await (await request(db,'GET')).json();
  assert.equal(first.models.length,20);
  const second=await (await request(db,'GET','?before='+first.next)).json();
  assert.equal(second.models.length,3);
  assert.equal(new Set([...first.models,...second.models].map(x=>x.id)).size,23);
  const limited=memoryDatabase({toolboxUsage:[{_id:42,count:256,bytes:2050}]});
  assert.equal((await request(limited,'POST','',{name:'New',scene})).status,409);
  assert.equal(limited.rows.toolboxUsage[0].count,256);
  assert.equal(limited.rows.toolboxModels?.length || 0,0);
});
