import assert from 'node:assert/strict';
import test from 'node:test';
import {noCooldown} from './cooldowns.js';

test('Gnarpy has no cooldown in Doomspire regardless of capitalization',()=>{
  assert.equal(noCooldown('doomspire','Gnarpy'),true);
  assert.equal(noCooldown('doomspire','  GNARPY '),true);
});
test('other players and other games keep their cooldowns',()=>{
  assert.equal(noCooldown('doomspire','Gnarpy2'),false);
  assert.equal(noCooldown('doomspire','Bustus'),false);
  assert.equal(noCooldown('fencing','Gnarpy'),false);
  assert.equal(noCooldown('doomspire',null),false);
  assert.equal(noCooldown('constructor','Gnarpy'),false);
});
