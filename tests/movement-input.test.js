import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {Physics} from '../epikblox-blank/public/physics.js';
import {attachMovementInput} from '../epikblox-blank/public/movement-input.js';

function setup(){
 const target=new EventTarget(),canvas=new EventTarget(),keys=new Set();let jumps=0,focused=false;
 canvas.focus=()=>{focused=true;};
 const dispose=attachMovementInput({target,canvas,keys,onJump:()=>jumps++});
 const key=(code,element,type='keydown')=>{const event=new Event(type,{cancelable:true});Object.defineProperties(event,{code:{value:code},target:{value:element}});target.dispatchEvent(event);return event;};
 return {keys,canvas,key,dispose,get jumps(){return jumps;},get focused(){return focused;}};
}

test('WASD still moves the real player after a toolbar button has focus',async()=>{
 await R.init();const input=setup();
 const physics=new Physics(R,{spawns:[[0,2,0]],parts:[{p:[0,-1,0],s:[100,2,100],q:[0,0,0,1],shape:1,solid:true}]},{authoritative:false});
 try{
  const player=physics.add('local',[0,2,0]);
  for(let i=0;i<120;i++)physics.step();
  const start=player.body.translation().z;
  assert(input.key('KeyW',{tagName:'BUTTON'}).defaultPrevented);
  for(let i=0;i<60;i++){physics.input(player,{n:i+1,x:0,z:input.keys.has('KeyW')?-1:0,j:false});physics.step();}
  assert(player.body.translation().z<start-12,'one second of W must move the character forward');
  input.key('KeyW',{tagName:'BUTTON'},'keyup');assert.equal(input.keys.size,0);
 }finally{input.dispose();physics.world.free();}
});

test('chat keeps its keys, and clicking the game restores canvas focus and jumping',()=>{
 const input=setup();
 for(const target of [{tagName:'INPUT'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{tagName:'DIV',isContentEditable:true}]){
  assert.equal(input.key('KeyW',target).defaultPrevented,false);input.key('Space',target);
 }
 assert.equal(input.keys.size,0);assert.equal(input.jumps,0);
 input.key('Space',{tagName:'BUTTON',closest:()=>({})});assert.equal(input.jumps,0);
 input.canvas.dispatchEvent(new Event('pointerdown'));assert(input.focused);assert.equal(input.canvas.tabIndex,0);
 input.key('Space',{tagName:'CANVAS'});assert.equal(input.jumps,1);
 input.dispose();input.key('KeyW',{tagName:'CANVAS'});assert.equal(input.keys.size,0);
});
