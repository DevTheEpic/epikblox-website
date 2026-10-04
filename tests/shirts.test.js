import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleCatalog} from '../src/catalog.js';
import {isCreationId, creationIdsOf, MAX_EQUIPPED_ACCESSORIES} from '../epikblox-blank/public/creations.js';

const origin = 'https://epikblox.example';
const id = () => crypto.randomUUID();
const shirt = id(), otherShirt = id(), pants = id(), hat = id();
const user = {_id: 'u1', data: {ownedItems: [], equippedItems: []}};
const post = (path, body) => new Request(origin + path, {method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
const noDB = () => { throw Error('Database must not be reached'); };

const world = ({kinds = {}, equipped = [], after = []} = {}) => {
  const calls = {reads: 0};
  const db = {collection: name => name === 'creations'
    ? {
      findOne: async q => { calls.lookup = q; return kinds[q._id] ? {kind: kinds[q._id]} : null; },
      find: q => ({toArray: async () => { calls.kindQuery = q; return q._id.$in.filter(i => kinds[i]).map(i => ({_id: i, kind: kinds[i]})); }})
    }
    : {
      updateOne: async (query, change) => { calls.update = {query, change}; return {matchedCount: 1}; },
      findOne: async () => ({data: {ownedItems: [shirt], equippedItems: calls.update ? (after.length ? after : equipped) : equipped}})
    }};
  return {calls, run: (path, body) => handleCatalog(post(path, body), {}, async () => user, (env, fn) => fn(db))};
};
const kept = update => update.change[0].$set['data.equippedItems'].$concatArrays;

test('creation ids are recognised and de-duplicated', () => {
  assert.equal(isCreationId(shirt), true);
  for (const bad of ['cone', '', null, shirt.toUpperCase(), shirt + 'x']) assert.equal(isCreationId(bad), false);
  assert.deepEqual(creationIdsOf(['cone', shirt, shirt, pants]), [shirt, pants]);
  assert.deepEqual(creationIdsOf(undefined), []);
  assert.equal(creationIdsOf(Array.from({length: 40}, id), 5).length, 5);
});

test('unknown item names are rejected before any database work', async () => {
  assert.equal((await handleCatalog(post('/api/catalog/buy', {itemId: 'not-an-item'}), {}, async () => user, noDB)).status, 404);
});

test('an uploaded item that does not exist cannot be bought', async () => {
  const {run, calls} = world();
  assert.equal((await run('/api/catalog/buy', {itemId: shirt})).status, 404);
  assert.equal(calls.lookup._id, shirt);
  assert.deepEqual([...calls.lookup.kind.$in].sort(), ['accessory', 'pants', 'shirt', 'tshirt']);
});

test('buying any uploaded item is free, account-scoped and never charges Bobux', async () => {
  for (const kind of ['shirt', 'pants', 'tshirt', 'accessory']) {
    const {run, calls} = world({kinds: {[shirt]: kind}});
    const response = await run('/api/catalog/buy', {itemId: shirt, price: 999});
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).owned, [shirt]);
    assert.equal(calls.update.query._id, 'u1');
    assert.equal(calls.update.query['data.bobux'], undefined);
    assert.equal(calls.update.change.$inc, undefined);
    assert.equal(calls.update.change.$addToSet['data.ownedItems'], shirt);
  }
});

test('equipping a shirt swaps the old shirt but keeps pants and accessories', async () => {
  const {run, calls} = world({kinds: {[shirt]: 'shirt', [otherShirt]: 'shirt', [pants]: 'pants', [hat]: 'accessory'}, equipped: [otherShirt, pants, hat], after: [pants, hat, shirt]});
  const response = await run('/api/avatar/equip', {itemId: shirt, equipped: true});
  assert.equal(response.status, 200);
  assert.equal(calls.update.query['data.ownedItems'], shirt);
  const [filter, add] = kept(calls.update);
  const removed = filter.$filter.cond.$not[0].$in[1];
  assert.deepEqual([...removed].sort(), [otherShirt, shirt].sort());
  assert.deepEqual(add, [shirt]);
});

test('a shirt and a t-shirt are separate slots', async () => {
  const {run, calls} = world({kinds: {[shirt]: 'shirt', [otherShirt]: 'tshirt'}, equipped: [otherShirt]});
  await run('/api/avatar/equip', {itemId: shirt, equipped: true});
  assert.deepEqual(kept(calls.update)[0].$filter.cond.$not[0].$in[1], [shirt]);
});

test('uploaded accessories stack up to the limit', async () => {
  const worn = Array.from({length: MAX_EQUIPPED_ACCESSORIES}, id);
  const kinds = Object.fromEntries(worn.map(i => [i, 'accessory']));
  kinds[hat] = 'accessory';
  const full = world({kinds, equipped: worn});
  const refused = await full.run('/api/avatar/equip', {itemId: hat, equipped: true});
  assert.equal(refused.status, 409);
  assert.equal(full.calls.update, undefined);
  const room = world({kinds, equipped: worn.slice(1)});
  assert.equal((await room.run('/api/avatar/equip', {itemId: hat, equipped: true})).status, 200);
  assert.deepEqual(kept(room.calls.update)[0].$filter.cond.$not[0].$in[1], [hat]);
});

test('removing an item only removes that item', async () => {
  const {run, calls} = world({kinds: {[shirt]: 'shirt'}});
  const response = await run('/api/avatar/equip', {itemId: shirt, equipped: false});
  assert.equal(response.status, 200);
  const [filter, add] = kept(calls.update);
  assert.deepEqual(filter.$filter.cond.$not[0].$in, ['$$id', [shirt]]);
  assert.deepEqual(add, []);
});
