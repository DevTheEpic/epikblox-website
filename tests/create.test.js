import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleCreate, handleCreations, checkFile} from '../src/create.js';
import {canCreate} from '../epikblox-blank/public/creators.js';

const origin = 'https://epikblox.example';
const png = (w, h) => { const b = new Uint8Array(40); b.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]); const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h); return b; };
const glb = () => { const json=JSON.stringify({asset:{version:'2.0'},meshes:[{primitives:[{attributes:{POSITION:0}}]}],accessors:[{count:3}]});const padded=json.padEnd(Math.ceil(json.length/4)*4,' '),b=new Uint8Array(20+padded.length),v=new DataView(b.buffer);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,b.length,true);v.setUint32(12,padded.length,true);v.setUint32(16,0x4e4f534a,true);b.set(new TextEncoder().encode(padded),20);return b; };
const post = (kind, body, type, name = 'Cool Hat') => new Request(`${origin}/api/create/items?kind=${kind}&name=${encodeURIComponent(name)}`, {method: 'POST', headers: {Origin: origin, 'Content-Type': type}, body});
const noDB = () => { throw Error('Database must not be reached'); };
const as = username => async () => username ? {_id: 'u1', username} : null;

test('the creator allowlist includes kaynem12 case-insensitively', () => {
  for (const n of ['Gnarpy', 'BUSTUS', ' bob ', 'Cleetus', 'BluLaGamer', 'kaynem12', 'KAYNEM12']) assert.equal(canCreate(n), true);
  for (const n of ['someone', 'Bobby', '', null]) assert.equal(canCreate(n), false);
});
test('everyone else gets a 404 on the page and API', async () => {
  for (const user of [null, 'randomplayer']) {
    assert.equal((await handleCreate(new Request(origin + '/create'), {}, as(user), noDB)).status, 404);
    assert.equal((await handleCreate(new Request(origin + '/api/create/items?kind=tshirt'), {}, as(user), noDB)).status, 404);
    assert.equal((await handleCreate(post('tshirt', png(128, 128), 'image/png'), {}, as(user), noDB)).status, 404);
  }
});
test('uploads need same-origin, valid kind, name and content type', async () => {
  const bad = new Request(`${origin}/api/create/items?kind=tshirt&name=x`, {method: 'POST', headers: {Origin: 'https://evil.example', 'Content-Type': 'image/png'}, body: png(8, 8)});
  assert.equal((await handleCreate(bad, {}, as('Bob'), noDB)).status, 403);
  assert.equal((await handleCreate(post('hat', png(8, 8), 'image/png'), {}, as('Bob'), noDB)).status, 400);
  assert.equal((await handleCreate(new Request(`${origin}/api/create/items?kind=accessory&name=x&attach=feet`, {method: 'POST', headers: {Origin: origin, 'Content-Type': 'model/gltf-binary'}, body: glb()}), {}, as('Bob'), noDB)).status, 400);
  assert.equal((await handleCreate(post('tshirt', png(8, 8), 'image/png', '<b>'), {}, as('Bob'), noDB)).status, 400);
  assert.equal((await handleCreate(post('tshirt', png(8, 8), 'text/html'), {}, as('Bob'), noDB)).status, 415);
});
test('file contents are verified, not just the declared type', () => {
  assert.equal(checkFile('tshirt', png(128, 128)), null);
  assert.match(checkFile('tshirt', png(4000, 4000)), /1024/);
  assert.match(checkFile('tshirt', new Uint8Array(64)), /PNG/);
  assert.equal(checkFile('accessory', glb()), null);
  assert.match(checkFile('accessory', new Uint8Array(64)), /GLB|glb/);
});
test('a valid upload is stored under the signed-in creator only', async () => {
  let saved;
  const db = {collection: () => ({countDocuments: async q => { assert.equal(q.ownerId, 'u1'); return 0; }, insertOne: async d => { saved = d; }})};
  const response = await handleCreate(post('accessory', glb(), 'model/gltf-binary'), {}, as('Cleetus'), (env, fn) => fn(db));
  assert.equal(response.status, 201);
  assert.equal(saved.ownerId, 'u1'); assert.equal(saved.kind, 'accessory'); assert.equal(saved.name, 'Cool Hat');
});

test('creations are listed publicly without the file data and with the creator', async () => {
  const found = [{_id: 'a1', name: 'Pumpkin Tee', kind: 'tshirt', createdAt: new Date(), ownerId: 'u1', ownerName: 'Gnarpy'}];
  const db = {collection: name => name === 'creations'
    ? {find: (q, o) => { assert.deepEqual([...q.kind.$in].sort(), ['accessory', 'pants', 'shirt', 'tshirt']); assert.equal(o.projection.data, 0); return {sort: () => ({limit: () => ({toArray: async () => found})})}; }}
    : {find: () => ({toArray: async () => [{_id: 'u1', playerId: 7}]})}};
  const response = await handleCreations(new Request(origin + '/api/catalog/creations'), {}, (env, fn) => fn(db));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.items[0].creator, {name: 'Gnarpy', id: 7});
  assert.equal(body.items[0].data, undefined);
});
test('public image route only serves clothing and rejects other methods', async () => {
  let query;
  const db = {collection: () => ({findOne: async q => { query = q; return null; }})};
  const missing = await handleCreations(new Request(origin + '/api/catalog/creations/' + crypto.randomUUID() + '/image'), {}, (env, fn) => fn(db));
  assert.equal(missing.status, 404);
  assert.deepEqual([...query.kind.$in].sort(), ['pants', 'shirt', 'tshirt']);
  const post = await handleCreations(new Request(origin + '/api/catalog/creations', {method: 'POST'}), {}, noDB);
  assert.equal(post.status, 405);
});

test('shirts and pants accept template PNGs and are stored with their own kind', async () => {
  for (const kind of ['shirt', 'pants']) {
    let saved;
    const db = {collection: () => ({countDocuments: async () => 0, insertOne: async d => { saved = d; }})};
    const response = await handleCreate(post(kind, png(585, 559), 'image/png', 'Plain ' + kind), {}, as('Gnarpy'), (env, fn) => fn(db));
    assert.equal(response.status, 201);
    assert.equal(saved.kind, kind);
    assert.equal(saved.type, 'image/png');
    assert.equal(saved.attach, undefined);
    assert.equal((await response.json()).item.kind, kind);
  }
  assert.equal((await handleCreate(post('shirt', png(2000, 2000), 'image/png'), {}, as('Gnarpy'), noDB)).status, 400);
  assert.equal((await handleCreate(post('pants', glb(), 'model/gltf-binary'), {}, as('Gnarpy'), noDB)).status, 415);
});

test('accessories remember where they attach and default to the body', async () => {
  const saves = [];
  const db = {collection: () => ({countDocuments: async () => 0, insertOne: async d => { saves.push(d); }})};
  const upload = attach => new Request(`${origin}/api/create/items?kind=accessory&name=Fur${attach ? '&attach=' + attach : ''}`, {method: 'POST', headers: {Origin: origin, 'Content-Type': 'model/gltf-binary'}, body: glb()});
  for (const attach of [null, 'head', 'body']) assert.equal((await handleCreate(upload(attach), {}, as('Gnarpy'), (env, fn) => fn(db))).status, 201);
  assert.deepEqual(saves.map(s => s.attach), ['body', 'head', 'body']);
});

test('uploaded accessories are served as models and described publicly', async () => {
  const id = crypto.randomUUID();
  const bytes = glb();
  const stored = {_id: id, name: 'Tail', kind: 'accessory', attach: 'head', type: 'model/gltf-binary', data: btoa(String.fromCharCode(...bytes))};
  let query;
  const db = {collection: () => ({findOne: async (q, o) => { query = q; return o.projection.data === 1 ? stored : {...stored, data: undefined}; }})};
  const model = await handleCreations(new Request(`${origin}/api/catalog/creations/${id}/model`), {}, (env, fn) => fn(db));
  assert.equal(model.status, 200);
  assert.equal(query.kind, 'accessory');
  assert.equal(model.headers.get('Content-Type'), 'model/gltf-binary');
  assert.deepEqual(new Uint8Array(await model.arrayBuffer()), bytes);
  const info = await handleCreations(new Request(`${origin}/api/catalog/creations/${id}`), {}, (env, fn) => fn(db));
  assert.deepEqual(await info.json(), {id, name: 'Tail', kind: 'accessory', attach: 'head'});
});

test('the public list can be filtered by kind and rejects unknown kinds', async () => {
  let query;
  const db = {collection: name => name === 'creations'
    ? {find: q => { query = q; return {sort: () => ({limit: () => ({toArray: async () => []})})}; }}
    : {find: () => ({toArray: async () => []})}};
  assert.equal((await handleCreations(new Request(origin + '/api/catalog/creations?kind=pants'), {}, (env, fn) => fn(db))).status, 200);
  assert.equal(query.kind, 'pants');
  assert.equal((await handleCreations(new Request(origin + '/api/catalog/creations?kind=hat'), {}, noDB)).status, 400);
});

test('shirts and pants must match the 585 by 559 template exactly', () => {
  for (const kind of ['shirt', 'pants']) {
    assert.equal(checkFile(kind, png(585, 559)), null);
    assert.match(checkFile(kind, png(128, 128)), /585 by 559/);
    assert.match(checkFile(kind, png(559, 585)), /585 by 559/);
  }
  assert.equal(checkFile('tshirt', png(128, 128)), null);
});

const webp = () => { const b = new Uint8Array(24); b.set([0x52, 0x49, 0x46, 0x46], 0); b.set([0x57, 0x45, 0x42, 0x50], 8); return b; };
const postFace = (body, type, name = 'Grin') => new Request(`${origin}/api/create/items?kind=face&name=${encodeURIComponent(name)}`, {method: 'POST', headers: {Origin: origin, 'Content-Type': type}, body});

test('creators can upload PNG and WebP faces into the faces collection', async () => {
  for (const [bytes, type] of [[png(256, 256), 'image/png'], [webp(), 'image/webp']]) {
    let saved;
    const db = {collection: name => { assert.equal(name, 'faces'); return {countDocuments: async () => 0, insertOne: async d => { saved = d; }}; }};
    const response = await handleCreate(postFace(bytes, type, 'Big Grin'), {}, as('Bob'), (env, fn) => fn(db));
    assert.equal(response.status, 201);
    assert.equal(saved._id, 'big-grin');
    assert.equal(saved.name, 'Big Grin');
    assert.equal(saved.type, type);
    assert.equal(saved.ownerId, 'u1');
    assert.deepEqual((await response.json()).item, {id: 'big-grin', name: 'Big Grin', kind: 'face', createdAt: saved.createdAt.toJSON(), totalSales: 0, lastWeekSales: 0});
  }
});

test('face uploads reject reserved names, wrong types, fake images and duplicates', async () => {
  assert.equal((await handleCreate(postFace(png(8, 8), 'image/png', 'Smile'), {}, as('Bob'), noDB)).status, 400);
  assert.equal((await handleCreate(postFace(png(8, 8), 'image/png', '<b>'), {}, as('Bob'), noDB)).status, 400);
  assert.equal((await handleCreate(postFace(png(8, 8), 'image/gif'), {}, as('Bob'), noDB)).status, 415);
  assert.equal((await handleCreate(postFace(webp(), 'image/png'), {}, as('Bob'), noDB)).status, 400);
  assert.equal((await handleCreate(postFace(new Uint8Array(64), 'image/png'), {}, as('Bob'), noDB)).status, 400);
  const taken = {collection: () => ({countDocuments: async () => 0, insertOne: async () => { throw Object.assign(new Error('Duplicate key'), {code: 11000}); }})};
  assert.equal((await handleCreate(postFace(png(256, 256), 'image/png'), {}, as('Bob'), (env, fn) => fn(taken))).status, 409);
  const full = {collection: () => ({countDocuments: async () => 100})};
  assert.equal((await handleCreate(postFace(png(256, 256), 'image/png'), {}, as('Bob'), (env, fn) => fn(full))).status, 409);
});

test('faces are listed and deleted only for their owner', async () => {
  let listed, removed;
  const db = {collection: () => ({
    find: q => { listed = q; return {sort: () => ({limit: () => ({toArray: async () => [{_id: 'big-grin', name: 'Big Grin', createdAt: new Date()}]})})}; },
    deleteOne: async q => { removed = q; return {deletedCount: 1}; }
  })};
  const list = await handleCreate(new Request(origin + '/api/create/items?kind=face'), {}, as('Bob'), (env, fn) => fn(db));
  assert.equal(list.status, 200);
  assert.deepEqual(listed, {ownerId: 'u1'});
  assert.equal((await list.json()).items[0].kind, 'face');
  const del = await handleCreate(new Request(origin + '/api/create/faces/big-grin', {method: 'DELETE', headers: {Origin: origin}}), {}, as('Bob'), (env, fn) => fn(db));
  assert.equal(del.status, 200);
  assert.deepEqual(removed, {_id: 'big-grin', ownerId: 'u1'});
  assert.equal((await handleCreate(new Request(origin + '/api/create/faces/big-grin', {method: 'DELETE', headers: {Origin: origin}}), {}, as('someone'), noDB)).status, 404);
});


test('kaynem12 can upload every supported creation type and bans still apply',async()=>{
 for(const kind of ['accessory','shirt','pants','tshirt','face']){
  let saved;
  const db={collection:()=>({countDocuments:async()=>0,insertOne:async d=>{saved=d;}})};
  const response=await handleCreate(post(kind,kind==='accessory'?glb():png(kind==='shirt'||kind==='pants'?585:128,kind==='shirt'||kind==='pants'?559:128),kind==='accessory'?'model/gltf-binary':'image/png','Original Item'),{},as('kaynem12'),(_,fn)=>fn(db));
  assert.equal(response.status,201,kind);assert.equal(saved.ownerId,'u1');
 }
 assert.equal((await handleCreate(new Request(origin+'/create'),{},async()=>({username:'kaynem12',moderation:{ban:{reason:'test',expiresAt:null}}}),noDB)).status,404);
});
