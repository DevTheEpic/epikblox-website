import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp, mkdir, writeFile, symlink, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNativeApp, createNativeHttpHandler} from './native-accounts.js';

test('native HTTP serves only public files and bounds request bodies while ignoring the former upstream setting', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'epik-native-'));
  const publicDir = join(temporary, 'public');
  await mkdir(join(publicDir, 'login'), {recursive:true});
  await writeFile(join(publicDir, 'login', 'index.html'), '<!doctype html><title>Native login</title>');
  await writeFile(join(temporary, 'secret.txt'), 'secret-must-not-be-served');
  await symlink(join(temporary, 'secret.txt'), join(publicDir, 'exposed.txt'));
  await writeFile(join(publicDir, '.env'), 'hidden-must-not-be-served');
  const handler = createNativeHttpHandler({env:{WEBSITE_ORIGIN:'https://old-upstream.invalid'}, publicDir});
  const server = http.createServer(handler);
  t.after(async () => {server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(temporary,{recursive:true,force:true});});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base + '/login');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('Content-Type'), /text\/html/);
  assert.match(await page.text(), /Native login/);
  assert.equal((await fetch(base + '/login', {method:'HEAD'})).status, 200);
  for (const path of ['/exposed.txt', '/.env', '/%2e%2e/secret.txt', '/a%2f..%2f..%2fsecret.txt']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(await response.text(), /must-not-be-served/);
  }
  const capability = await (await fetch(base + '/api/portable')).json();
  assert.equal(capability.backend, 'render-mongodb');
  assert.equal(capability.databaseConfigured, false);
  const preflight = await fetch(base + '/api/portable', {method:'OPTIONS', headers:{Origin:'null'}});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'), null);
  const oversized = await fetch(base + '/api/portable', {method:'POST', headers:{'Content-Type':'application/json'}, body:'x'.repeat(65537)});
  assert.equal(oversized.status, 413);
  const direct = await fetch(base + '/api/me');
  assert.equal(direct.status, 503);
  assert.equal((await direct.json()).code, 'DATABASE_NOT_CONFIGURED');
  const bridge = await fetch(base + '/api/portable-bridge');
  assert.equal(bridge.status, 200);
  assert.match(bridge.headers.get('Content-Security-Policy'), /connect-src https:\/\/epikblox-website\.onrender\.com/);
  assert.doesNotMatch(await bridge.text(), /old-upstream|workers\.dev/);
});

test('public origin is explicit and does not trust request hosts or unsafe URL configuration', async () => {
  for (const value of ['http://epikblox.test', 'https://user:pass@epikblox.test', 'https://epikblox.test/path']) {
    assert.throws(() => createNativeApp({env:{PUBLIC_ORIGIN:value}}), /PUBLIC_ORIGIN/);
  }
  const app = createNativeApp({env:{PUBLIC_ORIGIN:'https://epikblox.test'}});
  assert.equal((await app(new Request('https://untrusted.test/api/portable'))).status, 400);
});
