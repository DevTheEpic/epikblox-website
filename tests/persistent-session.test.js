import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import {memoryDatabase} from './helpers/memory-database.js';

async function fixture() {
  const token='native-persistent-session-fixture';
  const tokenHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('base64url');
  const db=memoryDatabase({users:[{_id:'persist-user',username:'NativeSessionCheck',usernameKey:'nativesessioncheck',playerId:701,credentialVersion:0,policyAcceptance:{version:'2026-10-12'},data:{}}],sessions:[{_id:'persist-session',userId:'persist-user',tokenHash,credentialVersion:0,expiresAt:new Date(Date.now()+60000)}]});
  const env={USE_DATABASE:fn=>fn(db)};
  const request=(path,method='GET',origin='https://epik.test',cookie=token)=>new Request('https://epik.test'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:'__Host-epikblox_session='+cookie},...(['GET','HEAD'].includes(method)?{}:{body:'{}'})});
  return {db,fetch:(path,method,origin,cookie)=>worker.fetch(request(path,method,origin,cookie),env)};
}

test('a valid desktop session remains authenticated without a time expiry until logout',async()=>{
  const f=await fixture();
  const saved=await f.fetch('/api/account/session/persist','POST');
  assert.equal(saved.status,200);assert.deepEqual(await saved.json(),{saved:true});
  assert.match(saved.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax/);
  assert.equal(f.db.rows.sessions[0].persistent,true);assert.equal(f.db.rows.sessions[0].expiresAt,null);
  assert.equal((await(await f.fetch('/api/me')).json()).loggedIn,true);
  const out=await f.fetch('/logout','POST');
  assert.equal(out.status,303);assert.match(out.headers.get('Set-Cookie'),/Max-Age=0/);
  assert.equal(f.db.rows.sessions.length,0);
  assert.equal((await(await f.fetch('/api/me')).json()).loggedIn,false);
});

test('persistent sessions cannot revive expired or revoked credentials and require same-origin POST',async()=>{
  const f=await fixture();
  assert.equal((await f.fetch('/api/account/session/persist','GET')).status,405);
  assert.equal((await f.fetch('/api/account/session/persist','POST','https://other.test')).status,403);
  assert.equal((await f.fetch('/api/account/session/persist','POST','https://epik.test','bad-token')).status,401);
  f.db.rows.sessions[0].expiresAt=new Date(0);f.db.rows.sessions[0].persistent=true;
  assert.equal((await f.fetch('/api/account/session/persist','POST')).status,401);
  f.db.rows.sessions[0].expiresAt=null;
  f.db.rows.users[0].credentialVersion=1;
  assert.equal((await(await f.fetch('/api/me')).json()).loggedIn,false);
  assert.equal((await f.fetch('/api/account/session/persist','POST')).status,401);
});
