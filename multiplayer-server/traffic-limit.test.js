import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrafficLimit} from './traffic-limit.js';

test('a full client catch-up queue plus tool messages does not kick the player',()=>{
  const limit=createTrafficLimit({now:()=>0});
  for(let i=0;i<128;i++)assert.equal(limit.allow(320,0),true);
  for(let i=0;i<20;i++)assert.equal(limit.allow(80,0),true);
  for(let i=1;i<=120;i++)assert.equal(limit.allow(320,i*50),true);
});
test('normal 60-message-per-second traffic can cross clock boundaries indefinitely',()=>{
  const limit=createTrafficLimit({now:()=>0});
  for(let i=0;i<3600;i++)assert.equal(limit.allow(320,i*1000/60),true);
});
test('sustained floods and oversized payloads are still bounded',()=>{
  const limit=createTrafficLimit({now:()=>0});
  for(let i=0;i<180;i++)assert.equal(limit.allow(100,0),true);
  assert.equal(limit.allow(100,0),false);
  assert.equal(limit.allow(100,1000/60+.001),true);
  assert.equal(limit.allow(4097,100),false);
  const bytes=createTrafficLimit({now:()=>0});
  for(let i=0;i<48;i++)assert.equal(bytes.allow(4096,0),true);
  assert.equal(bytes.allow(4096,0),false);
  assert.equal(bytes.allow(4096,100),true);
});
test('clock rollback cannot refill traffic allowance',()=>{
  const limit=createTrafficLimit({now:()=>1000});
  for(let i=0;i<180;i++)assert.equal(limit.allow(100,1000),true);
  assert.equal(limit.allow(100,0),false);assert.equal(limit.allow(100,1000),false);
});
