import assert from 'node:assert/strict';
import test from 'node:test';
import {cooldownFor} from './cooldowns.js';

test('Gnarpy has no cooldown in Doomspire regardless of capitalization',()=>{
  assert.equal(cooldownFor('doomspire','Gnarpy',6),0);
  assert.equal(cooldownFor('doomspire','  GNARPY ',.25),0);
});
test('Roxanne steals from gnarpus mua hahah bah',()=>{
  assert.equal(cooldownFor('doomspire','fox',6),0);
  assert.equal(cooldownFor('doomspire','  FOX ',.25),0); // how does this second thing work?? ???!
});
test('Vizarrd and ClassicIsBetter wait at most half a second in Doomspire',()=>{
  for (const name of ['Vizarrd','vizarrd','ClassicIsBetter','CLASSICISBETTER']) {
    assert.equal(cooldownFor('doomspire',name,6),.5);
    assert.equal(cooldownFor('doomspire',name,3),.5);
    assert.equal(cooldownFor('doomspire',name,.5),.5);
    assert.equal(cooldownFor('doomspire',name,.45),.45);
    assert.equal(cooldownFor('doomspire',name,.25),.25);
  }
});
test('other players and other games keep their cooldowns',()=>{
  assert.equal(cooldownFor('doomspire','Gnarpy2',3),3);
  assert.equal(cooldownFor('doomspire','Bustus',6),6);
  assert.equal(cooldownFor('fencing','Gnarpy',3),3);
  assert.equal(cooldownFor('fencing','Vizarrd',6),6);
  assert.equal(cooldownFor('doomspire',null,3),3);
  assert.equal(cooldownFor('constructor','Gnarpy',3),3);
});
