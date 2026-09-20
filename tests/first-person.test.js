import test from 'node:test';
import assert from 'node:assert/strict';
import {FIRST_PERSON_DISTANCE,isFirstPerson,zoomDistance} from '../epikblox-blank/public/first-person.js';
const IN=Math.exp(-100*.0015),OUT=Math.exp(100*.0015),MIN=.05,MAX=160;
test('zooming in reaches first person and one notch out leaves it',()=>{
 let d=14,notches=0;while(d>FIRST_PERSON_DISTANCE&&notches<100){d=zoomDistance(d,IN,MIN,MAX);notches++;}
 assert.equal(d,MIN);assert(notches<25);
 assert.equal(zoomDistance(MIN,OUT,MIN,MAX),3);
 assert.equal(zoomDistance(MIN,IN,MIN,MAX),MIN);assert.equal(zoomDistance(MIN,1,MIN,MAX),MIN);
});
test('third person zoom stays smooth and bounded',()=>{
 const d=zoomDistance(14,IN,MIN,MAX);assert(d<14&&d>10);assert(zoomDistance(14,OUT,MIN,MAX)>14);
 assert(zoomDistance(2.4,IN,MIN,MAX)>2);assert.equal(zoomDistance(1.6,IN,MIN,MAX),MIN);assert.equal(zoomDistance(200,OUT,MIN,MAX),MAX);
});
test('first person is decided by camera-to-head distance',()=>{
 const at=z=>({position:{distanceTo:t=>Math.hypot(0-t.x,0-t.y,z-t.z)}}),controls={target:{x:0,y:0,z:0}};
 assert.equal(isFirstPerson(at(.05),controls),true);assert.equal(isFirstPerson(at(FIRST_PERSON_DISTANCE),controls),true);assert.equal(isFirstPerson(at(3),controls),false);
});
