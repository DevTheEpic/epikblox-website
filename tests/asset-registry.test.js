import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { test } from 'node:test';
import { Buffer } from 'node:buffer';
import { MongoClient } from 'mongodb';
import { inspectAssetFile } from '../src/asset-media.js';
import {
  handleAssets, importLegacyPng, loadAssetMetadata, loadAssetMetadataBatch, loadOwnedAssetByDigest, prepareAssetRegistry
} from '../src/asset-registry.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNwVhNpAAACKwD+3ezivAAAAABJRU5ErkJggg==', 'base64');
const mesh = Buffer.from('version 1.00\n1\n[0,0,0][0,0,1][0,0,0][1,0,0][0,0,1][1,0,0][0,1,0][0,0,1][0,1,0]\n');
const wave = Buffer.alloc(44 + 8000, 128);
wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4);
wave.write('WAVEfmt ', 8); wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(8000, 24); wave.writeUInt32LE(8000, 28);
wave.writeUInt16LE(1, 32); wave.writeUInt16LE(8, 34);
wave.write('data', 36); wave.writeUInt32LE(8000, 40);
const hash = value => createHash('sha256').update(value).digest('hex');

test('PNG pixels, PCM samples and native text-mesh vertices are actually validated', async () => {
  const image = await inspectAssetFile(png, 'decal.png', 'image/png');
  assert.deepEqual([image.width, image.height], [1, 1]);
  assert.equal((await inspectAssetFile(wave, 'step.wav', 'audio/x-wav')).duration, 1);
  assert.equal((await inspectAssetFile(mesh, 'triangle.mesh', 'text/plain')).triangles, 1);
  const windowsMesh = Buffer.from(mesh.toString().replaceAll('\n', '\r\n'));
  assert.equal((await inspectAssetFile(windowsMesh, 'TRIANGLE.MESH')).triangles, 1);
  const badPng = Buffer.from(png); badPng[33] ^= 1;
  await assert.rejects(inspectAssetFile(badPng, 'bad.png'), /PNG/i);
  await assert.rejects(inspectAssetFile(Buffer.from('<svg onload="a()"/>'), 'fake.png', 'image/png'), /PNG/i);
  await assert.rejects(inspectAssetFile(png, 'active.html'), /choose/i);
  await assert.rejects(inspectAssetFile(png, 'fake.wav', 'image/png'), /declared file type/i);
  const badWav = Buffer.from(wave); badWav.writeUInt16LE(3, 20);
  await assert.rejects(inspectAssetFile(badWav, 'bad.wav'), /PCM/);
  await assert.rejects(inspectAssetFile(wave.subarray(0, -1), 'bad.wav'), /complete/);
  const badAlign = Buffer.from(wave); badAlign.writeUInt16LE(16, 34);
  await assert.rejects(inspectAssetFile(badAlign, 'bad.wav'), /rates/);
  for (const invalid of [
    mesh.toString().replace('1.00', '2.00'), mesh.toString().replace('\n1\n', '\n2\n'),
    mesh.toString().replace('[0,0,0]', '[1e300,0,0]'), mesh.toString().replace('[0,0,0]', '[NaN,0,0]'),
    mesh.toString() + '[0,0,0]', mesh.toString() + '\0'
  ]) await assert.rejects(inspectAssetFile(Buffer.from(invalid), 'bad.mesh'), /mesh/i);
  await assert.rejects(inspectAssetFile(Buffer.alloc(524289), 'big.png'), /524288/);
});

const testUri = process.env.EPIKBLOX_TEST_MONGODB_URI;
test('real Mongo uploads, public reads, ownership, quotas and publication migration', {skip: !testUri}, async t => {
  const client = new MongoClient(testUri);
  const dbName = 'epik_asset_test_' + randomBytes(8).toString('hex');
  await client.connect();
  let db = client.db(dbName);
  t.after(async () => {
    await db.dropDatabase();
    await client.close();
  });
  const actor = {playerId: 1001, username: 'AssetCreator', policyAcceptance: {version: '2026-10-12'}};
  const guest = {playerId: 1002, username: 'MeshCreator', policyAcceptance: actor.policyAcceptance};
  const banned = {playerId: 1003, username: 'Suspended', policyAcceptance: actor.policyAcceptance, moderation: {ban: {reason: 'fixture'}}};
  const pending = {playerId: 1004, username: 'PolicyPending'};
  const accounts = {signed: actor, second: guest, suspended: banned, pending};
  const origin = 'https://epikblox.example';
  const database = (_env, run) => run(db);
  const request = (route, init = {}) => handleAssets(new Request(origin + route, init), {DISCORD_REQUIRED: 'true'},
    async req => accounts[req.headers.get('Cookie')?.replace(/^session=/, '')], database);
  function upload(bytes, filename, name = 'Fixture', session = 'signed', headers = {}, extra) {
    const data = new FormData();
    data.append('name', name);
    data.append('file', new Blob([bytes]), filename);
    if (extra) data.append(...extra);
    return request('/api/assets', {method: 'POST', headers: {Origin: origin, Cookie: 'session=' + session, ...headers}, body: data});
  }
  async function value(response, status) {
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  }
  await prepareAssetRegistry(db);
  for (const [session, code] of [['none', 401], ['suspended', 403], ['pending', 403]]) {
    await value(await upload(png, 'x.png', 'Try', session), code);
  }
  await value(await upload(png, 'x.png', 'Try', 'signed', {Origin: 'https://elsewhere.example'}), 403);
  await value(await request('/api/assets', {method: 'POST', headers: {Cookie: 'session=signed'}}), 403);
  await value(await upload(png, 'x.png', 'Try', 'signed', {}, ['creatorId', '1002']), 400);
  await value(await upload(Buffer.from('bad'), 'x.png'), 400);
  await value(await upload(png, 'file.html'), 415);
  await value(await upload(Buffer.alloc(5 * 1024 * 1024 + 65536), 'large.wav'), 413);
  const files = await Promise.all([
    upload(png, 'sprite.png', 'Glass'), upload(wave, 'tone.wav', 'Bell'),
    upload(mesh, 'ramp.mesh', 'Ramp'), upload(png, 'sprite.png', 'Glass')
  ]).then(values => Promise.all(values.map(response => value(response, 201))));
  const [image, sound, geometry, retry] = files.map(file => file.asset);
  assert.equal(image.id, retry.id);
  assert.equal(image.uri, 'epikbloxassetid://' + image.id);
  assert.equal(image.sha256, hash(png));
  assert.equal(image.creatorId, actor.playerId);
  assert.equal(image.creator, actor.username);
  assert.deepEqual([image.width, image.height, sound.duration, geometry.triangles], [1, 1, 1, 1]);
  const other = (await value(await upload(png, 'other.png', 'Glass', 'second'), 201)).asset;
  assert.notEqual(other.id, image.id);
  assert.equal(other.creatorId, guest.playerId);
  assert.equal(await db.collection('mediaAssetFiles').countDocuments(), 3);
  for (const [asset, data] of [[image, png], [sound, wave], [geometry, mesh]]) {
    const route = '/api/assets/' + asset.id;
    assert.deepEqual((await value(await request(route), 200)).asset, asset);
    const file = await request(route + '/content');
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), asset.mediaType);
    assert.equal(Number(file.headers.get('content-length')), data.length);
    assert.equal(file.headers.get('x-content-sha256'), hash(data));
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), data);
    const head = await request(route + '/content', {method: 'HEAD'});
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('etag'), '"' + hash(data) + '"');
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    const cached = await request(route + '/content', {headers: {'if-none-match': file.headers.get('etag')}});
    assert.equal(cached.status, 304);
  }
  const audioUrl = '/api/assets/' + sound.id + '/content';
  const ranged = await request(audioUrl, {headers: {Range: 'bytes=40-43'}});
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get('content-range'), 'bytes 40-43/' + wave.length);
  assert.deepEqual(Buffer.from(await ranged.arrayBuffer()), wave.subarray(40, 44));
  assert.equal((await request(audioUrl, {headers: {Range: 'bytes=10000-10001'}})).status, 416);
  const first = await value(await request('/api/assets?limit=2'), 200);
  const next = await value(await request('/api/assets?limit=2&before=' + first.nextBefore), 200);
  assert.equal(new Set([...first.assets, ...next.assets].map(item => item.id)).size, 4);
  assert.equal(next.nextBefore, null);
  const imageList = await value(await request('/api/assets?type=image'), 200);
  assert.deepEqual(imageList.assets.map(item => item.id), [other.id, image.id]);
  await value(await request('/api/assets?limit=51'), 400);
  await value(await request('/api/assets?before=0'), 400);
  await value(await request('/api/assets/9007199254740992'), 404);
  await value(await request('/api/assets/' + image.id, {method: 'DELETE'}), 405);
  await db.collection('mediaAssets').insertOne({_id: 999999, type: 'image', visibility: 'private', sha256: image.sha256,
    name: 'Private fixture', creatorId: 123456, createdAt: new Date()});
  await value(await request('/api/assets/999999/content'), 404);
  assert.equal(await loadAssetMetadata(db, 999999), null);
  assert.equal(await loadOwnedAssetByDigest(db, pending, hash(png)), null);
  assert.equal((await loadOwnedAssetByDigest(db, actor, hash(png))).id, image.id);
  const batch = await loadAssetMetadataBatch(db, [image.id, sound.id, 999999]);
  assert.deepEqual(new Set(batch.map(doc => doc.id)), new Set([image.id, sound.id]));
  const migrated = await importLegacyPng(db, pending, png.toString('base64'));
  assert.ok(migrated.id);
  assert.equal((await importLegacyPng(db, pending, png.toString('base64'))).id, migrated.id);
  assert.equal((await importLegacyPng(db, actor, png.toString('base64'))).id, image.id);
  assert.ok(!(await value(await request('/api/assets'), 200)).assets.some(item => item.id === migrated.id));
  assert.deepEqual((await value(await request('/api/assets/' + migrated.id), 200)).asset, migrated);
  accounts.approved = {...pending, policyAcceptance: actor.policyAcceptance};
  const later = (await value(await upload(png,'same.png','Later public copy','approved'),201)).asset;
  assert.notEqual(later.id,migrated.id);
  assert.equal((await importLegacyPng(db,pending,png.toString('base64'))).id,migrated.id);
  const transaction = client.startSession();
  try {
    await assert.rejects(transaction.withTransaction(async () => {
      await importLegacyPng(db, banned, png.toString('base64'), {session: transaction});
      throw new Error('publication rolled back');
    }), /rolled back/);
  } finally { await transaction.endSession(); }
  assert.equal(await loadOwnedAssetByDigest(db, banned, hash(png)), null);
  await db.collection('mediaAssetUsage').updateOne({_id: guest.playerId}, {$set: {count: 1000}});
  await value(await upload(mesh, 'ramp.mesh', 'Over quota', 'second'), 409);
  assert.equal((await db.collection('mediaAssetUsage').findOne({_id: guest.playerId})).count, 1000);
  await db.collection('mediaAssetUploadAttempts').updateMany({}, {$set: {count: 30}});
  const throttled = await upload(mesh, 'ramp.mesh', 'Too many');
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get('Retry-After')) > 0);
  assert.equal((await loadAssetMetadata(db, geometry.id)).sha256, hash(mesh));
});
