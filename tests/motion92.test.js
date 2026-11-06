import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {transform} from 'esbuild';
import {cycle92,motionPose92} from '../scripts/animations92.mjs';
import {motionPose91} from '../scripts/animations91.mjs';
import {transitionMotion92} from '../epikblox-blank/public/motion92.js';
import {patchMotion92} from '../src/motion92.js';
test('R15 run has a distinct knee recovery and delayed elbow/wrist motion while R6 keeps its leg rhythm',()=>{
 const angles=Array.from({length:97},(_,i)=>motionPose92('R15','Run','RightKnee',i/96)[0]);assert.ok(Math.max(...angles)>100);assert.ok(Math.min(...angles)<20);
 for(let i=0;i<97;i++){const t=i/96;assert.deepEqual(motionPose92('R6','Run','RightHip',t),motionPose91('R6','Run','RightHip',t));}
 for(const j of ['RightElbow','RightWrist','Waist']){const a=motionPose92('R15','Run',j,.13),b=motionPose92('R15','Run',j,.38);assert.ok(a.some((v,i)=>Math.abs(v-b[i])>2));}
});
test('periodic joint curves close without a velocity snap',()=>{
 const keys=[[0,0],[.2,40],[.6,-20],[1,0]],e=1e-5;assert.equal(cycle92(keys,0),cycle92(keys,1));assert.ok(Math.abs((cycle92(keys,e)-cycle92(keys,0))/e-(cycle92(keys,1)-cycle92(keys,1-e))/e)<.1);
 for(const j of ['RightHip','RightKnee','RightAnkle','Waist','RightShoulder','RightElbow'])for(const clip of ['Walk','Run']){const a=motionPose92('R15',clip,j,0),b=motionPose92('R15',clip,j,1);a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-8));}
});
test('walk/run blending carries normalized foot phase and leaves equip timing untouched',()=>{
 const action=(name,duration,time=0)=>({time,getClip:()=>({name,duration})});let calls=[];const actor={rigType:'R15',action:action('Walk',1.04,.26),transitions:{transition:(...args)=>calls.push(args)}};const run=action('Run',.72);transitionMotion92(actor,run,.32,.32);assert.ok(Math.abs(run.time-.18)<1e-8);assert.equal(calls[0][2],.2);
 actor.action=run;const armed=action('RunArmed',.72);transitionMotion92(actor,armed,.45,.32);assert.equal(armed.time,run.time);assert.equal(calls[1][2],.45);
 const idle=action('Idle',3.6);transitionMotion92(actor,idle,.32,.32);assert.equal(idle.time,0);assert.equal(calls[2][2],.26);
});
test('bounded transition adapter compiles and rejects an unknown factory',async()=>{
 const source=await fs.readFile(new URL('../qa/native86/game85.js',import.meta.url),'utf8'),out=patchMotion92(source);assert.equal(patchMotion92(out),out);assert.ok(out.includes('__motion92(this,nn,Ht,vr.body)'));await transform(out);assert.throws(()=>patchMotion92('unknown'),/signature changed/);
});
