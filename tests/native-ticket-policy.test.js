import test from 'node:test';
import assert from 'node:assert/strict';
import {retiredClient117} from '../src/client-release117.js';
import worker from '../src/worker.js';
import {memoryDatabase} from './helpers/memory-database.js';

test('released Rust clients reach account authorization and obtain real signed game tickets',async()=>{
 const token='native-ticket-policy-fixture';
 const tokenHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('base64url');
 const user={_id:'native-ticket-user',username:'NativeTicketFixture',usernameKey:'nativeticketfixture',playerId:700,policyAcceptance:{version:'2026-10-12'},discord:{id:'123456789012345678'},data:{}};
 const db=memoryDatabase({users:[user],sessions:[{tokenHash,userId:user._id,expiresAt:new Date(Date.now()+60000)}]});
 const env={CLIENT117_CUTOFF:'true',DISCORD_REQUIRED:'true',MULTIPLAYER_SECRET:'native-ticket-test-secret-with-at-least-32-characters',MULTIPLAYER_URL:'wss://epikblox-website.onrender.com',USE_DATABASE:fn=>fn(db)};
 for(const version of ['0.4.0','0.4.1','0.4.2']){
  const request=cookie=>new Request('https://epik.test/api/multiplayer-ticket?game=crossroads',{method:'POST',headers:{Origin:'https://epik.test','User-Agent':'EpikbloxApp/Desktop/1.290.11430 EpikbloxNativeRust/'+version,...(cookie?{Cookie:'__Host-epikblox_session='+token}:{})}});
  const fetch=async r=>retiredClient117(r,{enabled:true})||worker.fetch(r,env);
  assert.equal((await fetch(request(false))).status,401);
  const response=await fetch(request(true));assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.server,env.MULTIPLAYER_URL+'/');
  const payload=JSON.parse(Buffer.from(data.token.split('.')[0],'base64url'));
  assert.equal(payload.name,user.username);assert.equal(payload.gameId,'crossroads');assert.equal(payload.playerId,700);
 }
});
