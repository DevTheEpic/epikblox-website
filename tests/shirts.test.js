import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleCatalog} from '../src/catalog.js';
import {isCreationId, shirtIdOf, CREATION_ID_PATTERN} from '../epikblox-blank/public/creations.js';

const origin = 'https://epikblox.example';
const shirt = crypto.randomUUID();
const user = {_id: 'u1', data: {ownedItems: [], equippedItems: []}};
const post = (path, body) => new Request(origin + path, {method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
const noDB = () => { throw Error('Database must not be reached'); };

test('creation ids are recognised and a single shirt is picked from equipped items', () => {
  assert.equal(isCreationId(shirt), true);
  for (const bad of ['cone', '', null, shirt.toUpperCase(), shirt + 'x']) assert.equal(isCreationId(bad), false);
  assert.equal(shirtIdOf(['cone', shirt]), shirt);
  assert.equal(shirtIdOf(['cone']), null);
  assert.equal(shirtIdOf(undefined), null);
});

test('unknown item names are rejected before any database work', async () => {
  assert.equal((await handleCatalog(post('/api/catalog/buy', {itemId: 'not-an-item'}), {}, async () => user, noDB)).status, 404);
});

test('a shirt that does not exist cannot be bought', async () => {
  const db = {collection: name => name === 'creations' ? {countDocuments: async q => { assert.equal(q._id, shirt); assert.equal(q.kind, 'tshirt'); return 0; }} : {}};
  const response = await handleCatalog(post('/api/catalog/buy', {itemId: shirt}), {}, async () => user, (env, fn) => fn(db));
  assert.equal(response.status, 404);
});

test('buying a shirt is free, account-scoped and never charges Bobux', async () => {
  let update;
  const db = {collection: name => name === 'creations'
    ? {countDocuments: async () => 1}
    : {updateOne: async (query, change) => { update = {query, change}; return {matchedCount: 1}; }, findOne: async () => ({data: {ownedItems: [shirt]}})}};
  const response = await handleCatalog(post('/api/catalog/buy', {itemId: shirt, price: 999}), {}, async () => user, (env, fn) => fn(db));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).owned, [shirt]);
  assert.equal(update.query._id, 'u1');
  assert.equal(update.query['data.bobux'], undefined);
  assert.equal(update.change.$inc, undefined);
  assert.equal(update.change.$addToSet['data.ownedItems'], shirt);
});

test('equipping a shirt requires owning it and swaps out any other shirt', async () => {
  let pipeline, query;
  const db = {collection: name => name === 'creations'
    ? {countDocuments: async () => 1}
    : {updateOne: async (q, p) => { query = q; pipeline = p; return {matchedCount: 1}; }, findOne: async () => ({data: {equippedItems: [shirt]}})}};
  const response = await handleCatalog(post('/api/avatar/equip', {itemId: shirt, equipped: true}), {}, async () => user, (env, fn) => fn(db));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).equipped, [shirt]);
  assert.equal(query['data.ownedItems'], shirt);
  const set = pipeline[0].$set['data.equippedItems'].$concatArrays;
  assert.equal(set[0].$filter.cond.$not[0].$regexMatch.regex, CREATION_ID_PATTERN);
  assert.deepEqual(set[1], [shirt]);
});

test('removing a shirt only removes that shirt', async () => {
  let pipeline;
  const db = {collection: name => name === 'creations'
    ? {countDocuments: async () => 1}
    : {updateOne: async (q, p) => { pipeline = p; return {matchedCount: 1}; }, findOne: async () => ({data: {equippedItems: []}})}};
  const response = await handleCatalog(post('/api/avatar/equip', {itemId: shirt, equipped: false}), {}, async () => user, (env, fn) => fn(db));
  assert.equal(response.status, 200);
  const set = pipeline[0].$set['data.equippedItems'].$concatArrays;
  assert.deepEqual(set[0].$filter.cond.$not[0].$in, ['$$id', [shirt]]);
  assert.deepEqual(set[1], []);
});
