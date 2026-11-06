import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import {createHellMaze94} from '../epikblox-blank/public/hell-maze94.js';
async function harness(reduced=false){
 const dom=new JSDOM('<body><div id="classic-hud"><button>Leave Game</button></div></body>',{pretendToBeVisual:true}),win=dom.window,doc=win.document,frames=new Map(),palette=new Set();let next=0,now=1000,released=0;
 win.matchMedia=()=>({matches:reduced});win.requestAnimationFrame=fn=>{frames.set(++next,fn);return next;};win.cancelAnimationFrame=id=>frames.delete(id);
 win.HTMLCanvasElement.prototype.getContext=()=>({fillStyle:'',fillRect(){palette.add(this.fillStyle);}});
 class Renderer{constructor(){this.domElement=doc.createElement('canvas');}setPixelRatio(){}setSize(){}render(){}dispose(){released++;}forceContextLoss(){}}
 const original=()=>{},runtime={renderer:{render:original},graphics:{profile:{level:3}},hud:{menu:{open:false}},setHorrorInput94(value){this.frozen=value;}};
 const maze=await createHellMaze94(runtime,doc,{seed:121,engine:{...T,WebGLRenderer:Renderer}});
 const advance=(count=1)=>{for(let i=0;i<count;i++){now+=80;const batch=[...frames.values()];frames.clear();for(const f of batch)f(now);}};
 const pointer=(type,x,y,id=1)=>{const e=new win.Event(type,{bubbles:true,cancelable:true});Object.assign(e,{clientX:x,clientY:y,pointerId:id,pointerType:'touch'});maze.renderer.domElement.dispatchEvent(e);};
 return {dom,doc,runtime,maze,palette,advance,pointer,original,get released(){return released;},close(){maze.dispose();dom.window.close();}};
}
test('static maze adds only its canvas, has no creature, and matches the original red/black palette',async()=>{
 const h=await harness();try{assert.equal(h.doc.body.children.length,2);assert.equal(h.doc.querySelectorAll('button').length,1);assert.equal(h.doc.querySelectorAll('#hell-controls94,#hell-scan94,.hell-return,.hell-pad').length,0);assert.equal(h.maze.scene.children.length,2);assert.equal(h.maze.creature,undefined);assert.equal(h.maze.scene.getObjectByName('MazeWanderer94'),undefined);assert.deepEqual([...h.palette].sort(),['#000','#be1018','#eb2831']);
 const walls=h.maze.scene.getObjectByName('StaticMazeWalls95'),texture=walls.material.map,version=texture.version;assert.ok(walls.material.isMeshBasicMaterial);assert.equal(walls.geometry.parameters.height,12);assert.equal(texture.magFilter,T.NearestFilter);h.advance(20);assert.ok(texture.version>version);assert.notEqual(texture.offset.y,0);assert.ok(h.maze.scene.fog.density>=.128&&h.maze.scene.fog.density<=.152);
 h.maze.dispose();assert.equal(h.runtime.renderer.render,h.original);assert.equal(h.runtime.frozen,false);assert.equal(h.released,1);assert.equal(h.doc.body.children.length,1);
 }finally{h.close();}
});
test('invisible touch gestures move and look, release on cancel, and yield to the existing Core GUI',async()=>{
 const h=await harness();try{h.advance();const start=h.maze.position;h.pointer('pointerdown',100,300);h.pointer('pointermove',100,240);h.advance(12);assert.ok(Math.hypot(h.maze.position.x-start.x,h.maze.position.z-start.z)>1);h.pointer('pointercancel',100,240);const stopped=h.maze.position;h.advance(8);assert.deepEqual(h.maze.position,stopped);
 const angle=h.maze.camera.rotation.y;h.pointer('pointerdown',800,300,2);h.pointer('pointermove',840,300,2);h.advance();assert.notEqual(h.maze.camera.rotation.y,angle);h.pointer('pointerup',840,300,2);
 h.runtime.hud.menu.open=true;h.pointer('pointerdown',100,300);h.pointer('pointermove',100,240);h.advance(8);assert.deepEqual(h.maze.position,stopped);
 }finally{h.close();}
});
test('reduced motion holds static walls, fog and camera roll steady',async()=>{
 const h=await harness(true);try{const map=h.maze.scene.getObjectByName('StaticMazeWalls95').material.map,version=map.version;h.advance(30);assert.equal(map.version,version);assert.deepEqual(map.offset.toArray(),[0,0]);assert.equal(h.maze.scene.fog.density,.14);assert.equal(h.maze.camera.rotation.z,0);}finally{h.close();}
});
