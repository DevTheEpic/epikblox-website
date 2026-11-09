import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import {NativePhysics} from '../native-physics.js';
import {createLinuxRoomHost} from './linux.mjs';

await R.init();
const host = process.env.EPIKBLOX_OPENRBX_HOST || await createLinuxRoomHost();
const map = JSON.parse(await readFile(new URL('../map.json', import.meta.url)));
const physics = new NativePhysics(R, map, host);
try {
  await physics.open();
  const first = physics.add('first', map.spawns[0], false, {name:'RoomCheckA',playerId:1});
  const second = physics.add('second', map.spawns[1], false, {name:'RoomCheckB',playerId:2});
  for (let frame = 0; frame < 100; frame++) await physics.stepNative();
  assert(first.grounded && second.grounded, 'Both characters must land in Crossroads');
  const start = first.body.translation().y;
  const other = second.body.translation().y;
  let peak = start;
  for (let frame = 0; frame < 100; frame++) {
    physics.input(first, {x:0,z:0,j:frame===0});
    await physics.stepNative();
    peak = Math.max(peak, first.body.translation().y);
  }
  assert(peak - start > 6.8 && peak - start < 8.7, 'Expected the Studio jump height, got '+(peak-start));
  assert(Math.abs(second.body.translation().y - other)<0.4 && first.grounded);
  let burst;
  physics.onBlast = value => {burst = value;};
  const impact = [-54, 6, -56];
  physics.explode(impact, 12, {id:7,owner:'first'});
  await physics.stepNative();
  assert.equal(burst?.radius, 12);
  assert.deepEqual(burst.p, impact);
  console.log('Crossroads native room passed with two characters, jump', (peak-start).toFixed(3), 'studs and a 12-stud blast.');
} finally {
  physics.dispose();
  await host.close?.();
}
