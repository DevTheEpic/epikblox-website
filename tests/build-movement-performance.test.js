import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import * as T from 'three';
import {Physics} from '../multiplayer-server/physics.js';
import {Physics as ClientPhysics} from '../epikblox-blank/public/physics.js';
import {takeInput,acknowledgeInput} from '../multiplayer-server/input-timeline.js';
import {replaceBuildPhysics} from '../multiplayer-server/build-rooms.js';
import {newBuildWorld,buildWorldToMap} from '../src/build-model.js';
import {createBuildRenderer} from '../src/build-renderer.js';
await R.init();
const part=(id,x=0)=>({id,name:'Brick',p:[x,1.5,0],s:[4,3,4],q:[0,0,0,1],shape:1,color:'#c4281c',surface:'studs',locked:false});

for(const mode of ['jump','angled step','slow frames'])test('input gaps preserve '+mode+' without server pullback',()=>{
  const world=newBuildWorld();world.spawn=[-5,.04,mode==='angled step'?-2.4:0];world.parts=world.parts.slice(0,1);world.parts.push(part('brick'));
  const client=new ClientPhysics(R,buildWorldToMap(world),{authoritative:false}),server=new Physics(R,buildWorldToMap(world));
  try{
    const a=client.add('walker'),b=server.add('walker'),p={actor:b,queue:[]},history=new Map();let sequence=0,ack=0,maxError=0,sent=[];
    // Vary render pacing, and leave the server input queue empty in midair.
    for(let tick=0;tick<480;tick++){
      if(tick%3===0){const count=mode==='slow frames'?1:tick%60<24?2:3;
        for(let n=0;n<count;n++){const frame={n:++sequence,x:1,z:mode==='angled step'?-.1:0,j:mode!=='angled step'&&sequence%90===6};client.input(a,frame);client.step();history.set(sequence,client.snapshot(a).p);sent.push(frame);}}
      if(tick%9===0){p.queue.push(...sent);sent=[];}
      server.input(b,takeInput(p,tick*1000/60));server.step();acknowledgeInput(p);
      const data=server.snapshot(b);
      if(data.ackPosition&&data.ack!==ack){maxError=Math.max(maxError,Math.hypot(...data.ackPosition.map((v,k)=>v-history.get(data.ack)[k])));ack=data.ack;}
    }
    assert.ok(maxError<.04,'correction distance '+maxError);assert.equal(b.revision,0);
  }finally{client.dispose();server.dispose();}
});

test('a disconnected airborne player still falls after the bounded packet grace period',()=>{
  const physics=new Physics(R,buildWorldToMap(newBuildWorld()));
  try{const a=physics.add('walker',[15,20,0]),p={actor:a,queue:[]};
    for(let i=0;i<180;i++){physics.input(a,takeInput(p,i*1000/60));physics.step();acknowledgeInput(p);}
    assert.ok(a.body.translation().y<.1);assert.equal(a.waitingForInput,false);
    p.queue.push({n:1,x:0,z:0,j:false});physics.input(a,takeInput(p,3001));assert.equal(a.revision,1);
  }finally{physics.dispose();}
});

test('Build edits retain movement inputs and unchanged collider handles',()=>{
  const world=newBuildWorld();world.parts.push(part('a',12),part('b',24));
  const physics=new Physics(R,buildWorldToMap(world));
  try{
    const a=physics.add('owner'),frame={n:25,x:1,z:0,j:false},player={actor:a,queue:[frame],lastReceived:25};
    const room={id:'build:map',physics,players:new Map([['owner',player]])},floor=physics.parts.colliders.get(0),b=physics.parts.colliders.get(3),before=physics.snapshot(a);
    const next=structuredClone(world);next.parts.splice(2,1);next.parts.push(part('new',32));
    replaceBuildPhysics(room,R,Physics,{world:next,name:'Test',revision:2});
    assert.equal(physics.parts.colliders.get(0),floor);assert.equal(physics.parts.colliders.get(2),b);assert.equal(b.userData.part,2);
    assert.equal(a.revision,before.revision);assert.deepEqual(player.queue,[frame]);assert.equal(player.lastReceived,25);assert.deepEqual(physics.snapshot(a).p,before.p);
    physics.input(a,takeInput(player,0));physics.step();acknowledgeInput(player);assert.equal(a.ack,25);
  }finally{physics.dispose();}
});

test('1500 Build bricks use three instanced draws without multi-draw support; resizing reuses geometry',()=>{
  const scene=new T.Scene(),studs=new T.Texture(),inlets=new T.Texture(),view=createBuildRenderer(scene,studs,inlets);
  try{
    const parts=Array.from({length:1500},(_,i)=>part('p'+i,i*5));parts.forEach(view.sync);
    assert.equal(view.meshes.length,3);assert.ok(view.meshes.every(m=>m.isInstancedMesh&&m.count===1500));
    const originalGeometry=view.meshes.map(m=>m.geometry);
    for(const mesh of view.meshes){const m=new T.Matrix4();mesh.getMatrixAt(4,m);assert.equal(m.elements[12],20);}
    const first=parts[0];view.sync({...first,p:[0,5,0],s:[4,6,4],color:'#0000ff'});
    const ray=new T.Raycaster(new T.Vector3(0,20,0),new T.Vector3(0,-1,0));scene.updateMatrixWorld(true);
    assert.ok(ray.intersectObjects(view.meshes,false).some(hit=>Math.abs(hit.point.y-8)<.01));
    view.remove('p0');assert.ok(view.meshes.every(m=>m.count===1499));
    // Removing an instance compacts the batch, but the moved instance retains
    // its identity when a later edit changes it.
    view.sync({...parts[1499],p:[9000,3,0],color:'#00ff00'});
    for(const mesh of view.meshes){const m=new T.Matrix4(),c=new T.Color();mesh.getMatrixAt(0,m);mesh.getColorAt(0,c);assert.equal(m.elements[12],9000);assert.equal(c.getHex(),0x00ff00);}
    view.sync({...first,surface:'smooth'});assert.deepEqual(view.meshes.map(m=>m.count),[1499,1499,1499,1]);
    for(let i=0;i<80;i++)view.sync({...first,s:[4+i*.4,3,4]});
    assert.ok(view.meshes.every(m=>m.count<=1500));
    assert.deepEqual(view.meshes.slice(0,3).map(m=>m.geometry),originalGeometry);
    for(const mesh of view.meshes.filter(m=>m.material.map)){
      const shader={uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader};mesh.material.onBeforeCompile(shader,{});
      assert.match(shader.vertexShader,/uv \* vec2\(length\(instanceMatrix\[0\].xyz\),length\(instanceMatrix\[2\].xyz\)\)/,'stud repeats follow brick dimensions');
    }
  }finally{view.dispose();studs.dispose();inlets.dispose();}assert.equal(scene.children.length,0);
});
