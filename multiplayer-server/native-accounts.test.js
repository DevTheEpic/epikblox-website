import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { createNativeApp } from './native-accounts.js';

const ORIGIN = 'https://epikblox-website.onrender.com';
const SECRET = 'native-accounts-test-secret-0123456789abcdef';
const COOKIE = '__Host-epikblox_session';
const FIXTURE_ALPHA_KEY='fixture-signup-key-only';
const PASSWORD = 'fixture-password-123';
const colors = {
  head: '#f5cd30', torso: '#c4281c', leftarm: '#f5cd30',
  rightarm: '#f5cd30', leftleg: '#4b974b', rightleg: '#4b974b'
};

// Exercise real handlers against a small Mongo contract fixture, never a real account.
function clone(value) {
  if (value instanceof Date) return new Date(value);
  if (value instanceof ObjectId) return new ObjectId(value.toHexString());
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
  }
  return value;
}
const at = (value, path) => path.split('.').reduce((node, key) => node?.[key], value);
function setAt(value, path, item) {
  const parts = path.split('.');
  let node = value;
  for (const part of parts.slice(0, -1)) node = node[part] ??= {};
  node[parts.at(-1)] = clone(item);
}
const scalar = value => value instanceof ObjectId ? value.toHexString()
  : value instanceof Date ? value.getTime() : value;
function matches(row, query = {}) {
  return Object.entries(query).every(([key, expected]) => {
    const actual = scalar(at(row, key));
    if (expected && typeof expected === 'object' && !(expected instanceof Date) && !(expected instanceof ObjectId)) {
      return Object.entries(expected).every(([op, value]) => {
        if (op === '$gt') return actual > scalar(value);
        if (op === '$gte') return actual >= scalar(value);
        if (op === '$lt') return actual < scalar(value);
        if (op === '$lte') return actual <= scalar(value);
        if (op === '$in') return value.some(item => actual === scalar(item));
        throw new Error(`Unsupported fixture query ${op}`);
      });
    }
    return actual === scalar(expected);
  });
}
function project(row, projection) {
  if (!projection) return clone(row);
  const included = Object.entries(projection).filter(([, include]) => include);
  const result = included.length ? {} : clone(row);
  for (const [key] of included) if (at(row, key) !== undefined) setAt(result, key, at(row, key));
  if (projection._id !== 0 && row._id) result._id = clone(row._id);
  else delete result._id;
  return result;
}
function memoryDatabase() {
  const rows = new Map();
  const database = {
    rows,
    async command(command) { assert.deepEqual(command, { ping: 1 }); return { ok: 1 }; },
    collection(name) {
      if (!rows.has(name)) rows.set(name, []);
      const documents = rows.get(name);
      return {
        async createIndex() { return 'fixture-index'; },
        async insertOne(input) {
          const value = clone(input);
          value._id ??= new ObjectId();
          if (documents.some(row => scalar(row._id) === scalar(value._id)
            || (name === 'users' && row.usernameKey === value.usernameKey))) {
            throw Object.assign(new Error('Duplicate fixture key'), { code: 11000 });
          }
          documents.push(value);
          return { acknowledged: true, insertedId: clone(value._id) };
        },
        async findOne(query, options = {}) {
          const row = documents.find(value => matches(value, query));
          return row ? project(row, options.projection) : null;
        },
        find(query = {}, options = {}) {
          let selected = documents.filter(row => matches(row, query));
          const cursor = {
            sort(specification) {
              const [[key, direction]] = Object.entries(specification);
              selected.sort((a, b) => scalar(at(a, key)) < scalar(at(b, key)) ? -direction
                : scalar(at(a, key)) > scalar(at(b, key)) ? direction : 0);
              return cursor;
            },
            limit(count) { selected = selected.slice(0, count); return cursor; },
            async toArray() { return selected.map(row => project(row, options.projection)); }
          };
          return cursor;
        },
        async updateOne(query, update, options={}) {
          let row = documents.find(value => matches(value, query));
          if (!row){if(!options.upsert)return {matchedCount:0,modifiedCount:0};row=clone(query);for(const [key,value] of Object.entries(update.$setOnInsert??{}))setAt(row,key,value);documents.push(row);}
          for(const [key,value] of Object.entries(update.$inc??{}))setAt(row,key,(at(row,key)||0)+value);
          for (const [key, value] of Object.entries(update.$set ?? {})) setAt(row, key, value);
          return { matchedCount: 1, modifiedCount: 1 };
        },
        async deleteOne(query) {
          const index = documents.findIndex(value => matches(value, query));
          if (index < 0) return { deletedCount: 0 };
          documents.splice(index, 1);
          return { deletedCount: 1 };
        }
      };
    }
  };
  return database;
}
function setup(t) {
  const outbound = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Native account requests must not call any HTTP upstream');
  });
  t.after(() => assert.equal(outbound.mock.callCount(), 0, 'No Cloudflare or other HTTP calls'));
  const database = memoryDatabase();
  const app = createNativeApp({
    env: { PUBLIC_ORIGIN: ORIGIN, MULTIPLAYER_SECRET: SECRET, ALPHA_KEY_SHA256:createHash('sha256').update(FIXTURE_ALPHA_KEY).digest('hex') },
    useDatabase: callback => callback(database)
  });
  return { app, database };
}
async function portable(app, path, { method = 'GET', body, token, headers = {}, contentType = 'application/json' } = {}) {
  const response = await app(new Request(`${ORIGIN}/api/portable`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Origin: 'null',
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers
    },
    body: JSON.stringify({ path, method, contentType, ...(body === undefined ? {} : { body }) })
  }));
  const envelope = await response.json();
  let data;
  try { data = JSON.parse(envelope.body); } catch { data = envelope.body; }
  return { response, envelope, data, status: envelope.status ?? response.status };
}
async function signup(app, username = 'NativeTester') {
  const result = await portable(app, '/signup', {
    method: 'POST', contentType: 'application/x-www-form-urlencoded',
    body: new URLSearchParams({ characterName: username, password: PASSWORD, alphaKey: FIXTURE_ALPHA_KEY }).toString()
  });
  assert.equal(result.status, 303);
  assert.equal(result.envelope.headers.Location, '/');
  assert.match(result.envelope.session, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(result.response.headers.get('Set-Cookie'), null);
  return result.envelope.session;
}

test('native signup stores compatible PBKDF2 records and hashed sessions without any HTTP upstream', async t => {
  const { app, database } = setup(t);
  const token = await signup(app);
  const user = database.rows.get('users')[0];
  assert.equal(user.usernameKey, 'nativetester');
  assert.equal(user.password.algorithm, 'PBKDF2-HMAC-SHA256');
  assert.equal(user.password.iterations, 100000);
  assert.equal(user.password.hash, pbkdf2Sync(PASSWORD, Buffer.from(user.password.salt, 'base64'), 100000, 32, 'sha256').toString('base64'));
  const session = database.rows.get('sessions')[0];
  assert.equal(session.tokenHash, createHash('sha256').update(token).digest('base64url'));
  assert(!Object.values(session).includes(token), 'Raw bearer never stored');
  const me = await portable(app, '/api/me', { token });
  assert.equal(me.data.username, 'NativeTester');
  assert.equal(me.data.loggedIn, true);
  assert.equal(me.data.password, undefined);
  assert.equal((await portable(app, '/api/db-status')).data.connected, true);
});

test('native login accepts an existing PBKDF2 account without rewriting its password or saved data', async t => {
  const { app, database } = setup(t);
  const salt = Buffer.from('existing-salt-123');
  const password = {
    algorithm: 'PBKDF2-HMAC-SHA256', iterations: 100000, salt: salt.toString('base64'),
    hash: pbkdf2Sync(PASSWORD, salt, 100000, 32, 'sha256').toString('base64')
  };
  await database.collection('users').insertOne({
    username: 'ExistingPlayer', usernameKey: 'existingplayer', password,
    data: { bobux: 75, bodyColors: colors, joinedAt: new Date('2025-04-01T00:00:00Z') }
  });
  const credentials = value => ({ method: 'POST', contentType: 'application/x-www-form-urlencoded',
    body: new URLSearchParams({ characterName: 'EXISTINGPLAYER', password: value }).toString() });
  const invalid = await portable(app, '/login', credentials('wrong-password'));
  assert.equal(invalid.envelope.headers.Location, '/login?error=invalid_login');
  assert.equal(invalid.envelope.session, undefined);
  const login = await portable(app, '/login', credentials(PASSWORD));
  assert.equal(login.status, 303);
  assert.match(login.envelope.session, /^[A-Za-z0-9_-]{43}$/);
  const me = await portable(app, '/api/me', { token: login.envelope.session });
  assert.equal(me.data.username, 'ExistingPlayer');
  assert.equal(me.data.data.bobux, 75);
  assert.deepEqual(me.data.data.bodyColors, colors);
  assert.deepEqual(database.rows.get('users')[0].password, password);
});

test('native bearer session saves avatar, reads members/forums, signs multiplayer tickets and logs out', async t => {
  const { app, database } = setup(t);
  const token = await signup(app);
  const saved = await portable(app, '/api/avatar', { method: 'POST', token, body: JSON.stringify({ colors }) });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.saved, true);
  const me = await portable(app, '/api/me', { token });
  assert.deepEqual(me.data.data.bodyColors, colors);
  const members = await portable(app, '/api/members', { token });
  assert.equal(members.data.members[0].username, 'NativeTester');
  assert.deepEqual(members.data.members[0].bodyColors, colors);
  assert.equal(members.data.members[0].password, undefined);
  const topic = await portable(app, '/api/forums', { method: 'POST', token, body: JSON.stringify({ title: 'Render migration', body: 'An account created on the native backend.' }) });
  assert.equal(topic.status, 201);
  assert.match(topic.data.topicId, /^[a-f0-9]{24}$/);
  const list = await portable(app, '/api/forums', { token });
  assert.equal(list.data.topics[0].title, 'Render migration');
  assert.equal(list.data.topics[0].author.username, 'NativeTester');
  database.rows.get('forum_cooldowns')[0].until = new Date(0);
  const reply = await portable(app, `/api/forums/${topic.data.topicId}`, { method: 'POST', token, body: JSON.stringify({ body: 'A native reply.' }) });
  assert.equal(reply.status, 201);
  const detail = await portable(app, `/api/forums/${topic.data.topicId}`, { token });
  assert.equal(detail.data.posts[0].body, 'A native reply.');
  const ticket = await portable(app, '/api/multiplayer-ticket', { method: 'POST', token, body: '{}' });
  assert.equal(ticket.status, 200);
  assert.equal(ticket.data.server, 'wss://epikblox-website.onrender.com/');
  const [payload, signature] = ticket.data.token.split('.');
  assert.equal(signature, createHmac('sha256', SECRET).update(payload).digest('base64url'));
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  assert.equal(claims.name, 'NativeTester');
  assert.equal(claims.portable, true);
  assert.equal(claims.aud, 'epikblox-test');
  assert.deepEqual(claims.colors, colors);
  assert.equal(claims.exp - claims.iat, 60);
  const logout = await portable(app, '/logout', { method: 'POST', token });
  assert.equal(logout.envelope.session, null);
  assert.equal(logout.envelope.headers.Location, '/login');
  assert.equal((await portable(app, '/api/me', { token })).data.loggedIn, false);
  assert.equal(database.rows.get('sessions').length, 0);
});

test('native authorization rejects forged bearers and direct cross-origin writes; portable ignores ambient cookies', async t => {
  const { app } = setup(t);
  const token = await signup(app);
  const anonymous = await portable(app, '/api/me', { headers: { Cookie: `${COOKIE}=${token}` } });
  assert.equal(anonymous.data.loggedIn, false);
  assert.equal(anonymous.response.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(anonymous.response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal((await portable(app, '/api/me', { token: 'forged' })).status, 401);
  const forged = 'x'.repeat(43);
  assert.equal((await portable(app, '/api/me', { token: forged })).data.loggedIn, false);
  assert.equal((await portable(app, '/api/avatar', { method: 'POST', token: forged, body: JSON.stringify({ colors }) })).status, 401);
  for (const path of ['/api/avatar', '/api/forums', '/api/multiplayer-ticket', '/logout']) {
    const response = await app(new Request(`${ORIGIN}${path}`, {
      method: 'POST', headers: { Origin: 'https://untrusted.example', Cookie: `${COOKIE}=${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ colors })
    }));
    assert.equal(response.status, 403, path);
  }
  const unsupported = await portable(app, 'https://untrusted.example/api/me', { token });
  assert.equal(unsupported.status, 400);
  assert.equal((await portable(app, '/api/me', { token })).data.loggedIn, true, 'Cross-origin logout did not consume session');
});

test('native session expiration prevents account access and multiplayer ticket issuance', async t => {
  const { app, database } = setup(t);
  const token = await signup(app);
  database.rows.get('sessions')[0].expiresAt = new Date(0);
  assert.equal((await portable(app, '/api/me', { token })).data.loggedIn, false);
  assert.equal((await portable(app, '/api/members', { token })).status, 401);
  assert.equal((await portable(app, '/api/multiplayer-ticket', { method: 'POST', token, body: '{}' })).status, 401);
});

test('native missing database configuration returns an actionable 503 and never contacts an upstream', async t => {
  const outbound = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No upstream permitted'); });
  const app = createNativeApp({ env: { PUBLIC_ORIGIN: ORIGIN, MULTIPLAYER_SECRET: SECRET, ALPHA_KEY_SHA256:createHash('sha256').update(FIXTURE_ALPHA_KEY).digest('hex') } });
  const response = await app(new Request(`${ORIGIN}/api/db-status`));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'DATABASE_NOT_CONFIGURED');
  const result = await portable(app, '/api/db-status');
  assert.equal(result.status, 503);
  assert.equal(result.data?.code ?? result.envelope.code, 'DATABASE_NOT_CONFIGURED');
  assert.equal(outbound.mock.callCount(), 0);
});

test('native database outage stays a 503 across account operations without issuing a session or ticket', async t => {
  const outbound = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No upstream permitted'); });
  const app = createNativeApp({
    env: { PUBLIC_ORIGIN: ORIGIN, MULTIPLAYER_SECRET: SECRET, ALPHA_KEY_SHA256:createHash('sha256').update(FIXTURE_ALPHA_KEY).digest('hex') },
    useDatabase: async () => {
      throw Object.assign(new Error('Render could not reach MongoDB.'), { code: 'DATABASE_UNAVAILABLE', status: 503 });
    }
  });
  const token = 'x'.repeat(43);
  const operations = [
    ['/login', {
      method: 'POST', contentType: 'application/x-www-form-urlencoded',
      body: new URLSearchParams({ characterName: 'ExistingPlayer', password: PASSWORD }).toString()
    }],
    ['/api/me', { token }],
    ['/api/avatar', { token, method: 'POST', body: JSON.stringify({ colors }) }],
    ['/api/members', { token }],
    ['/api/forums', { token }],
    ['/api/db-status', {}],
    ['/api/multiplayer-ticket', { token, method: 'POST', body: '{}' }]
  ];
  for (const [path, options] of operations) {
    const result = await portable(app, path, options);
    assert.equal(result.status, 503, path);
    assert.equal(result.data?.code ?? result.envelope.code, 'DATABASE_UNAVAILABLE', path);
    assert.equal(result.envelope.session, undefined, path);
    assert.equal(result.data?.token, undefined, path);
    assert.notEqual(result.data?.loggedIn, false, `${path} must not disguise an outage as a logged-out state`);
  }
  assert.equal(outbound.mock.callCount(), 0);
});
