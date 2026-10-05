import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {handleBuild,buildPath} from '../src/build.js';
import {newBuildWorld,cleanBuildWorld,cleanBuildName} from '../src/build-model.js';
import {partGeometry,resizeFace} from '../src/build-geometry.js';
import {Physics} from '../epikblox-blank/public/physics.js';
import {heldToolRoots,createFirstPersonToolView} from '../epikblox-blank/public/first-person-tools.js';

const owner={playerId:4,username:'Bustus'},origin='https://example.test';
function database(){
  const rows=[];
  const matches=(row,query)=>Object.entries(query).every(([k,v])=>row[k]===v);
  const games={
    find(query){return {sort(){return this;},limit(){return this;},async toArray(){return rows.filter(row=>matches(row,query)).map(({world,...rest})=>rest);}};},
    async findOne(query){return rows.find(row=>matches(row,query));},
    async countDocuments(query){return rows.filter(row=>matches(row,query)).length;},
    async insertOne(row){rows.push(structuredClone(row));},
    async updateOne(query,update){const row=rows.find(row=>matches(row,query));if(!row)return {matchedCount:0};Object.assign(row,structuredClone(update.$set));row.revision+=update.$inc.revision;return {matchedCount:1};}
  };
  return {rows,collection(name){assert.equal(name,'privateBuildGames');return games;}};
}
const req=(path,method='GET',data,requestOrigin=origin)=>new Request(origin+path,{method,headers:{Origin:requestOrigin,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});

test('Build denies guests, other accounts, name/id impersonation, admins and banned owner before reading assets or games',async()=>{
  const denied=()=>{throw Error('Private data was accessed');};
  const users=[null,{playerId:5,username:'Bustus'},{playerId:4,username:'Other'},{playerId:8,username:'Admin',moderation:{permissions:['ban']}},{...owner,moderation:{ban:{reason:'test'}}}];
  for(const user of users)for(const path of ['/build','/build/client.js','/api/build/games','/%62uild/assets/hit.wav','/build%252fclient.js']){
    assert.ok(buildPath(new URL(origin+path).pathname));
    const response=await handleBuild(req(path),{ASSETS:{fetch:denied}},async()=>user,denied);
    assert.equal(response.status,404);assert.match(response.headers.get('cache-control'),/private, no-store/);
  }
});
test('owner can create, list, reopen, save; stale revisions and cross-origin writes cannot overwrite',async()=>{
  const db=database(),assets={fetch:async()=>new Response('asset')};
  const run=request=>handleBuild(request,{ASSETS:assets},async()=>owner,async(_,work)=>work(db));
  const page=await run(req('/build'));assert.equal(page.status,200);assert.match(await page.text(),/<h1>Build<\/h1>/);
  const asset=await run(req('/build/client.js'));assert.equal(asset.status,200);assert.equal(asset.headers.get('cache-control'),'private, no-store');
  assert.equal((await run(req('/build/secret'))).status,404);
  assert.equal((await run(req('/api/build/games','POST',{name:'Bad'},'https://other.test'))).status,403);
  let response=await run(req('/api/build/games','POST',{name:'  My world  '}));assert.equal(response.status,201);const created=await response.json();assert.equal(created.name,'My world');
  const list=await (await run(req('/api/build/games'))).json();assert.equal(list.games.length,1);assert.equal(list.games[0].world,undefined);
  const world=structuredClone(created.world);world.parts.push({id:'brick',name:'Brick',p:[5,.6,0],s:[4,1.2,2],q:[0,0,0,1],shape:1,color:'#c4281c',surface:'studs'});
  response=await run(req('/api/build/games/'+created.id,'PUT',{name:'Saved',world,revision:1}));assert.equal(response.status,200);assert.equal((await response.json()).revision,2);
  assert.equal((await run(req('/api/build/games/'+created.id,'PUT',{name:'Stale',world,revision:1}))).status,409);
  const reopened=await (await run(req('/api/build/games/'+created.id))).json();assert.equal(reopened.name,'Saved');assert.equal(reopened.world.parts.length,3);
  world.parts[2].s=[NaN,1,1];assert.equal((await run(req('/api/build/games/'+created.id,'PUT',{name:'Invalid',world,revision:2}))).status,400);
  assert.equal(db.rows[0].name,'Saved');
});
test('saved data sanitizes unknown fields and rejects nonfinite, duplicate, oversized and malformed bricks',()=>{
  const world=newBuildWorld();world.script='bad';assert.equal(cleanBuildWorld(world).script,undefined);
  assert.throws(()=>cleanBuildName(' '));assert.throws(()=>cleanBuildName('a'.repeat(61)));
  for(const change of [w=>w.parts.push(w.parts[0]),w=>w.parts[0].s[0]=257,w=>w.parts[0].p[1]=Infinity,w=>w.parts[0].q=[0,0,0,0],w=>w.parts[0].color='url(bad)']){
    const bad=structuredClone(world);change(bad);assert.throws(()=>cleanBuildWorld(bad));
  }
});
test('face scaling advances by studs, keeps the opposite face fixed, and supports rotated bricks',()=>{
  const part={p:[2,3,4],s:[4,1.2,2],q:[0,Math.sin(Math.PI/4),0,Math.cos(Math.PI/4)]};
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
    const step=axis===1?.4:1,small=resizeFace(part,axis,sign,sign*step*.2),large=resizeFace(part,axis,sign,sign*step*.8);
    assert.deepEqual(small.s,part.s);assert.ok(Math.abs(large.s[axis]-part.s[axis]-step)<1e-8);
    const direction=new T.Vector3().setComponent(axis,1).applyQuaternion(new T.Quaternion().fromArray(part.q));
    const oldFace=new T.Vector3().fromArray(part.p).addScaledVector(direction,-sign*part.s[axis]/2);
    const newFace=new T.Vector3().fromArray(large.p).addScaledVector(direction,-sign*large.s[axis]/2);
    assert.ok(oldFace.distanceTo(newFace)<1e-4);
  }
});
test('resized brick UVs preserve one stud per unit on top and bottom',()=>{
  for(const s of [[4,1.2,2],[9,8,7]]){
    const geometry=partGeometry({shape:1,s}),uv=geometry.attributes.uv;
    for(const face of [2,3]){
      const us=[],vs=[];for(let i=face*4;i<face*4+4;i++){us.push(uv.getX(i));vs.push(uv.getY(i));}
      assert.equal(Math.max(...us)-Math.min(...us),s[0]/2);assert.equal(Math.max(...vs)-Math.min(...vs),s[2]/4);
    }
    geometry.dispose();
  }
});
test('real physics supports walking, jumping and first-person yaw while stationary or strafing',async()=>{
  await R.init();const world=newBuildWorld(),map={version:3,spawns:[world.spawn],parts:world.parts.map(p=>({...p,solid:true,anchored:true,alpha:1}))};
  const physics=new Physics(R,map),actor=physics.add('test',world.spawn);
  try{
    for(let i=0;i<90;i++){physics.input(actor,{x:0,z:0,j:false});physics.step();}
    assert.ok(actor.grounded);const start=actor.body.translation();
    physics.input(actor,{x:0,z:0,j:false,lookYaw:1.3});physics.step();assert.equal(actor.yaw,1.3);
    for(let i=0;i<30;i++){physics.input(actor,{x:1,z:0,j:false,lookYaw:1.3});physics.step();}
    assert.ok(actor.body.translation().x>start.x+4);assert.equal(actor.yaw,1.3);
    physics.input(actor,{x:0,z:0,j:true});physics.step();assert.ok(actor.vy>0);
    for(let i=0;i<20;i++){physics.input(actor,{x:0,z:1,j:false});physics.step();}
    assert.ok(Math.abs(actor.yaw)<.01);
    physics.input(actor,{x:0,z:0,j:false,lookYaw:Infinity});physics.step();assert.ok(Number.isFinite(actor.yaw));
  }finally{physics.world.free();}
});
test('first-person tools retain grips, animate every frame, hide on death and preserve source materials',()=>{
  const root=new T.Group(),model=new T.Group(),hand=new T.Bone(),tool=new T.Group();hand.name='RightShoulder';root.add(model);model.add(hand);hand.add(tool);tool.userData.gameTool=true;tool.position.set(-1.5,4,2);
  const original=new T.Mesh(new T.BoxGeometry(1,2,3),new T.MeshPhongMaterial());tool.add(original);
  const actor={root,model,tool,dead:false,headPoint:new T.Vector3(0,5.5,0)},camera=new T.PerspectiveCamera(),view=createFirstPersonToolView(camera);
  const rendered=[],renderer={autoClear:true,clearDepth(){},render(scene,camera){scene.updateMatrixWorld(true);rendered.push({scene,camera});}};
  assert.deepEqual(heldToolRoots(actor),[tool]);view.update(actor,true);view.render(renderer);const holder=rendered.at(-1).scene.getObjectByName('FirstPersonTools'),mesh=holder.children[0];
  assert.equal(mesh.geometry,original.geometry);assert.notEqual(mesh.material,original.material);assert.equal(original.material.depthTest,true);assert.equal(mesh.material.depthTest,true);
  const first=mesh.matrix.clone();tool.position.y+=1;view.update(actor,true);assert.ok(Math.abs(mesh.matrix.elements[13]-first.elements[13]-1)<1e-6);
  const posed=mesh.matrix.clone();root.position.set(20,30,40);root.rotation.y=1.5;view.update(actor,true);assert.deepEqual(mesh.matrix.elements,original.matrixWorld.elements);assert.notDeepEqual(mesh.matrix.elements,posed.elements);
  assert.equal(renderer.autoClear,true);view.update(actor,false);assert.equal(holder.visible,false);actor.tool=null;tool.removeFromParent();view.update(actor,true);assert.equal(holder.children.length,0);
  actor.dead=true;view.update(actor,true);assert.equal(holder.visible,false);view.dispose();
});
