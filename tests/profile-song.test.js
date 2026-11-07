import test from 'node:test';
import assert from 'node:assert/strict';
import {canSetProfileSong, parseProfileSong, handleProfileSong} from '../src/profile-song.js';
import {parseTime, formatTime} from '../epikblox-blank/public/profile-song.js';

const id = '123e4567-e89b-12d3-a456-426614174000';

test('only Gnarpy, Bustus and Bob can set a profile song', () => {
  for (const name of ['Gnarpy', 'gnarpy', 'BUSTUS', 'Bob', ' bob ']) assert.equal(canSetProfileSong(name), true, name);
  for (const name of ['Bobby', 'Vizarrd', 'Cleetus', 'Kaynem12', '', null, undefined, 42, {}]) assert.equal(canSetProfileSong(name), false, String(name));
});

test('profile song ranges are validated', () => {
  assert.deepEqual(parseProfileSong({songId: id, start: 30, end: 75.25}).value, {songId: id, start: 30, end: 75.3});
  for (const body of [null, [], {}, {songId: 'x', start: 0, end: 10}, {songId: id, start: '0', end: 10}, {songId: id, start: -1, end: 10},
    {songId: id, start: 10, end: 10}, {songId: id, start: 10, end: 10.5}, {songId: id, start: 0, end: 601}, {songId: id, start: 8000, end: 8010},
    {songId: id, start: NaN, end: 10}, {songId: id, start: 0, end: Infinity}]) {
    assert.ok(parseProfileSong(body).error, JSON.stringify(body));
  }
});

test('time text parses minutes and seconds', () => {
  assert.equal(parseTime('1:15'), 75);
  assert.equal(parseTime('75'), 75);
  assert.equal(parseTime('0:30.5'), 30.5);
  assert.equal(parseTime('1:00:10'), 3610);
  for (const bad of ['', 'abc', '1:xx', '-5', '1:2:3:4']) assert.ok(Number.isNaN(parseTime(bad)), bad);
  assert.equal(formatTime(75), '1:15');
  assert.equal(formatTime(30.5), '0:30.5');
});

test('the API requires login, the allowed names and a same-origin request', async () => {
  const run = async (user, init) => {
    const request = new Request('https://example.test/api/profile-song', init);
    return handleProfileSong(request, {}, async () => user, async (_env, callback) => callback({
      collection: () => ({findOne: async () => ({_id: id, title: 'T', artist: 'A'}), updateOne: async () => ({})})
    }));
  };
  assert.equal((await run(null, {method: 'GET'})).status, 401);
  const post = {method: 'POST', headers: {Origin: 'https://example.test'}, body: JSON.stringify({songId: id, start: 0, end: 30})};
  assert.equal((await run({_id: 1, username: 'Vizarrd'}, post)).status, 403);
  assert.equal((await run({_id: 1, username: 'Gnarpy'}, {...post, headers: {Origin: 'https://evil.test'}})).status, 403);
  const saved = await run({_id: 1, username: 'Gnarpy'}, post);
  assert.equal(saved.status, 200);
  const data = await saved.json();
  assert.equal(data.profileSong.end, 30);
  assert.equal(data.profileSong.audioUrl, '/api/catalog/songs/' + id + '/audio');
  assert.equal((await run({_id: 1, username: 'Bob'}, {...post, body: '{bad'})).status, 400);
});
