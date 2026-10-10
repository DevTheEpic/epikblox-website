import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {createCameraObstruction,aimFromMuzzle,CAMERA_RADIUS} from '../epikblox-blank/public/camera-obstruction.js';
await R.init();
const q={x:0,y:0,z:0,w:1},v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
function scene(t){
 const world=new R.World({x:0,y:0,z:0}),physics={R,world};t.after(()=>world.free());
 function box(position,size,rotation=q,{sensor=false,map=true}={}){const c=world.createCollider(R.ColliderDesc.cuboid(...size).setTranslation(...position).setRotation(rotation).setSensor(sensor));c.userData={map};world.step();return c;}
 return{world,physics,box,resolve:createCameraObstruction(physics)};
}
test('camera stops in front of a wall even when the requested camera position is already inside or beyond it',t=>{
 const s=scene(t),wall=s.box([0,0,3],[4,4,1]),out=v();
 for(const z of [3,10]){
  s.resolve(v(),v(0,0,z),out);assert(out.z>1.6&&out.z<1.73);
  assert(!wall.intersectsShape(new R.Ball(CAMERA_RADIUS),out,q));
 }
});
test('volume clearance protects the near plane at rotated corners where a center ray would miss',t=>{
 const s=scene(t),angle=Math.PI/4,wall=s.box([0,0,3],[2,2,.4],{x:0,y:Math.sin(angle/2),z:0,w:Math.cos(angle/2)}),out=v();
 for(let x=-2;x<=2;x+=.2){
  s.resolve(v(x,0,0),v(x,0,6),out);
  assert(!wall.intersectsShape(new R.Ball(CAMERA_RADIUS-.001),out,q));
 }
});
test('shift-lock offset cannot pull the camera through a side wall and sensors or avatars do not block it',t=>{
 const s=scene(t),wall=s.box([1.4,0,2],[.25,4,6]),out=v();
 s.resolve(v(),v(1.75,0,5),out);assert(out.x<1.15-CAMERA_RADIUS);assert(!wall.containsPoint(out));
 s.world.removeCollider(wall,true);s.box([0,0,2],[2,2,.2],q,{sensor:true});s.box([0,0,4],[2,2,.2],q,{map:false});
 s.resolve(v(),v(0,0,6),out);assert.equal(out.z,6);
});
test('a ceiling or moving part overlapping the pivot gets separated without hiding the map',t=>{
 const s=scene(t),wall=s.box([0,1,0],[5,1,5]),out=v();
 s.resolve(v(0,.05,0),v(0,3,3),out);
 assert(out.y<-.28);assert(!wall.intersectsShape(new R.Ball(CAMERA_RADIUS-.001),out,q));
 const body=s.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0,-2,2));
 const moving=s.world.createCollider(R.ColliderDesc.cuboid(4,2,.3),body);moving.userData={map:true};s.world.step();
 for(let i=0;i<20;i++){
  body.setNextKinematicTranslation({x:0,y:-2,z:2-i*.04});s.world.step();
  s.resolve(v(0,-1,0),v(0,-1,6),out);
  assert(!moving.intersectsShape(new R.Ball(CAMERA_RADIUS-.001),out,q));
 }
});
test('actual game camera and firing blocks aim from the rendered view after OrbitControls position is restored',async t=>{
 const s=scene(t);s.box([0,0,3],[5,5,1]);s.box([0,0,-20],[5,5,1]);
 const source=await readFile(new URL('../epikblox-blank/public/game.js',import.meta.url),'utf8');
 const camera=new T.PerspectiveCamera(65,1,.03,1000);camera.position.set(0,0,3);camera.lookAt(v());camera.updateMatrixWorld();
 const renderedCamera=camera.clone(false),player=new T.Group(),sent=[];
 const context=vm.createContext({T,physics:{...s.physics,ray:(origin,direction,length)=>s.world.castRayAndGetNormal(new R.Ray(origin,direction),length,true)},
  player,local:{headPoint:v(),dead:false,equipped:1,root:player},epikCola:{update(){}},target:v(),cameraHead:v(),cameraOffset:v(),orbitPosition:v(),camera,renderedCamera,hasRenderedCamera:false,renderedFirstPerson:false,
  controls:{target:v(),update(){camera.lookAt(this.target);}},classicCamera:null,resolveCamera:s.resolve,extras:{update(){},destination(){}},syncCrosshair(){},FIRST_PERSON_DISTANCE:.7,firstPersonTools:{update(){}},now:100,
  joined:true,accountPaused:false,menuOpen:false,EPIKCOLA_SLOT:10,BOOMBOX_SLOT:11,lockedFirstPerson:()=>false,innerWidth:1000,innerHeight:1000,
  aimRay:new T.Raycaster(),aimPoint:new T.Vector2(),aimOrigin:v(),aimDirection:v(),mine:null,walkTarget:null,walkBlocked:0,reloadUntil:0,performance:{now:()=>100},
  combatView:{muzzle(_local,out){out.set(.2,0,.3);return true;}},aimFromMuzzle,sendTool:msg=>sent.push(msg)});
 const start=source.indexOf('    epikCola.update();'),end=source.indexOf('\n    clockHour=',start);assert(start>0&&end>start);
 vm.runInContext(source.slice(start,end),context);
 assert(renderedCamera.position.z<2);camera.position.copy(context.orbitPosition);camera.updateMatrixWorld();assert.equal(camera.position.z,3);
 const fireStart=source.indexOf('  function fire(event)'),fireEnd=source.indexOf('\n  const hasBoombox=',fireStart);
 vm.runInContext(source.slice(fireStart,fireEnd)+'\nfire({clientX:500,clientY:500});',context);
 assert.equal(sent.length,1);assert(sent[0].aim[2]<-.99,'shot goes toward the visible scene, not backward into the wall');assert(sent[0].target[2]<-18);
 assert(!source.includes('mapView.hideContaining('),'camera obstruction must never hide an entire map model');
});
test('targets behind the muzzle cannot reverse a shot, while targets ahead still converge at the cursor',()=>{
 const ray=new T.Ray(v(0,0,2),v(0,0,-1)),muzzle=v(.3,0,0),out=v();
 aimFromMuzzle(ray,v(0,0,1),muzzle,out);assert.deepEqual(out.toArray(),[0,0,-1]);
 aimFromMuzzle(ray,v(1,0,-10),muzzle,out);assert(out.x>0&&out.z<-.99);
});
