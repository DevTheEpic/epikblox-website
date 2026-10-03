import assert from 'node:assert/strict';
import test from 'node:test';
import {BOOMBOX_SLOT,canUseBoombox,isSongId} from './boombox.js';
import {canUseBoombox as clientCanUseBoombox} from '../epikblox-blank/public/boombox.js';
import {Combat} from './combat.js';

function arena(gameId = 'crossroads') {
  const physics = {
    map: {parts: [], gameId, tools: [1, 2, 3, 4]},
    time: 0,
    events: [],
    parts: {changed: new Map(), hide() {}, restoreIds() {}, setKinematic() {}, reset() {}, snapshot: () => []},
    add: () => ({
      revision: 0,
      yaw: 0,
      body: {
        translation: () => ({x: 0, y: 0, z: 0}),
        rotation: () => ({x: 0, y: 0, z: 0, w: 1})
      }
    }),
    setDead() {},
    place() {},
    spawn: () => [0, 0, 0]
  };

  const players = new Map();
  const events = [];
  const combat = new Combat(physics, players, event => events.push(event), {clock: () => physics.time});

  const add = name => {
    const player = {id: name, name, actor: physics.add(name)};
    combat.add(player);
    players.set(name, player);
    return player;
  };

  const tick = count => {
    for (let i = 0; i < count; i++) {
      physics.time += 1 / 60;
      combat.tick();
    }
  };

  return {physics, players, events, combat, add, tick};
}

test('only Gnarpy, Bob and Bustus can use the boombox, regardless of capitalization', () => {
  for (const name of ['Gnarpy', 'gnarpy', '  GNARPY ', 'Bob', 'bob', 'BOB', 'Bustus', 'bustus', ' BUSTUS ']) {
    assert.equal(canUseBoombox(name), true, name);
    assert.equal(clientCanUseBoombox(name), true, name);
  }

  for (const name of ['Bobby', 'Gnarpy2', 'Bustus2', 'Vizarrd', 'ClassicIsBetter', '', null, undefined, 42]) {
    assert.equal(canUseBoombox(name), false, String(name));
    assert.equal(clientCanUseBoombox(name), false, String(name));
  }
});

test('song ids are short lowercase slugs', () => {
  assert.equal(isSongId('jersey-nova'), true);
  assert.equal(isSongId('raining-tacos'), true);

  for (const value of ['', 'Jersey Nova', '../secret', 'a'.repeat(41), 7, null, {}, ['jersey-nova']]) {
    assert.equal(isSongId(value), false);
  }
});

test('the server only equips the boombox for allowed players', () => {
  const a = arena();

  for (const name of ['Gnarpy', 'Bob', 'Bustus']) {
    const player = a.add(name);
    a.tick(10);
    a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
    assert.equal(player.equipped, BOOMBOX_SLOT, name);
  }

  for (const name of ['Bustus2', 'Vizarrd', 'Gnarpy2']) {
    const player = a.add(name);
    a.tick(10);
    a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
    assert.equal(player.equipped, 0, name);
  }
});

test('other players cannot start music even if their equipped slot is forged', () => {
  const a = arena();
  const player = a.add('Visitor');
  a.tick(10);
  player.equipped = BOOMBOX_SLOT;
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'jersey-nova'});
  assert.equal(player.boombox, null);
  assert.equal('boombox' in a.combat.status(player), false);
});

test('an allowed player must hold the boombox to play songs', () => {
  const a = arena();
  const player = a.add('Gnarpy');
  a.tick(10);
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'jersey-nova'});
  assert.equal(player.boombox, null);
});

test('playing, looping, and stopping songs is reflected in the public status', () => {
  const a = arena();
  const player = a.add('Bustus');
  a.tick(10);
  a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'raining-tacos', loop: false});

  let status = a.combat.status(player);
  assert.equal(status.equipped, BOOMBOX_SLOT);
  assert.equal(status.boombox.song, 'raining-tacos');
  assert.equal(status.boombox.loop, false);
  assert.equal(status.boombox.age, 0);
  const first = status.boombox.n;

  a.tick(120);
  status = a.combat.status(player);
  assert.equal(status.boombox.n, first);
  assert(status.boombox.age >= 1.9 && status.boombox.age <= 2.1);

  a.combat.command(player, {op: 'boombox', action: 'loop', loop: true});
  assert.equal(a.combat.status(player).boombox.loop, true);

  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'jersey-nova'});
  status = a.combat.status(player);
  assert.equal(status.boombox.song, 'jersey-nova');
  assert.equal(status.boombox.loop, true);
  assert(status.boombox.n > first);
  assert.equal(status.boombox.age, 0);

  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'stop'});
  assert.equal('boombox' in a.combat.status(player), false);
});

test('invalid songs and commands are ignored', () => {
  const a = arena();
  const player = a.add('Bob');
  a.tick(10);
  a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});

  for (const data of [
    {op: 'boombox', action: 'play', song: '../../etc/passwd'},
    {op: 'boombox', action: 'play', song: 5},
    {op: 'boombox', action: 'play'},
    {op: 'boombox', action: 'explode', song: 'jersey-nova'},
    {op: 'boombox'}
  ]) {
    a.tick(20);
    a.combat.command(player, data);
    assert.equal(player.boombox, null);
  }
});

test('commands are rate limited to a few per second', () => {
  const a = arena();
  const player = a.add('Bob');
  a.tick(10);
  a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'jersey-nova'});
  const first = player.boombox.n;
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'raining-tacos'});
  assert.equal(player.boombox.n, first);
  assert.equal(player.boombox.song, 'jersey-nova');
  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'play', song: 'raining-tacos'});
  assert.equal(player.boombox.song, 'raining-tacos');
});

test('music keeps playing when the boombox is put away or replaced and stops when the player dies', () => {
  const a = arena();
  const player = a.add('Gnarpy');
  a.tick(10);

  const start = () => {
    a.tick(20);
    a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
    a.tick(20);
    a.combat.command(player, {op: 'boombox', action: 'play', song: 'jersey-nova'});
    assert.equal(player.boombox.song, 'jersey-nova');
  };

  start();
  a.tick(20);
  a.combat.command(player, {op: 'equip', slot: 0});
  assert.equal(player.equipped, 0);
  assert.equal(player.boombox.song, 'jersey-nova');
  assert.equal(a.combat.status(player).boombox.song, 'jersey-nova');

  a.tick(20);
  a.combat.command(player, {op: 'equip', slot: 2});
  assert.equal(player.equipped, 2);
  assert.equal(player.boombox.song, 'jersey-nova');

  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'stop'});
  assert.equal(player.boombox.song, 'jersey-nova');

  a.tick(20);
  a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
  a.tick(20);
  a.combat.command(player, {op: 'boombox', action: 'stop'});
  assert.equal(player.boombox, null);

  start();
  a.combat.kill(player);
  assert.equal(player.boombox, null);
  assert.equal(a.combat.status(player).dead, true);
});

test('holding the boombox does not fire anything', () => {
  const a = arena();
  const player = a.add('Gnarpy');
  a.tick(10);
  a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
  a.tick(20);
  a.combat.command(player, {op: 'use', aim: [0, 0, 1]});
  assert.equal(a.combat.projectiles.size, 0);
  assert.equal(a.events.some(event => event.op === 'projectile' || event.op === 'sword'), false);
});

test('the boombox works in games that only allow a few tools', () => {
  for (const id of ['fencing', 'speeding-wall', 'moon-falling']) {
    const a = arena(id);
    const player = a.add('Bob');
    a.tick(10);
    a.combat.command(player, {op: 'equip', slot: BOOMBOX_SLOT});
    assert.equal(player.equipped, BOOMBOX_SLOT, id);
  }
});
