import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import worker from '../src/worker.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {socialPresentation} from '../src/social-presentation.js';
import {networkKey} from '../src/network-bans.js';

const origin='https://epik.test';
function signup(name,password='signup-test-password',{path='/signup',source=origin,extra={}}={}){
 return new Request(origin+path,{method:'POST',headers:{Origin:source,'Content-Type':'application/x-www-form-urlencoded','CF-Connecting-IP':'203.0.113.45'},body:new URLSearchParams({characterName:name,password,...extra})});
}
test('signup creates a beta account and secure session without an alpha key or key binding',async()=>{
 const db=memoryDatabase(),env={USE_DATABASE:cb=>cb(db)};
 const response=await worker.fetch(signup('NewBetaPlayer'),env);
 assert.equal(response.status,303);assert.equal(response.headers.get('Location'),'/new/');assert.match(response.headers.get('Set-Cookie'),/HttpOnly/);assert.match(response.headers.get('Set-Cookie'),/Secure/);
 assert.equal(db.rows.users.length,1);assert.equal(db.rows.users[0].data.isBetaUser,true);assert.equal(db.rows.users[0].data.isAlphaUser,undefined);assert.equal(db.rows.users[0].password.algorithm,'PBKDF2-HMAC-SHA256');
 assert.equal(db.rows.users[0].alphaKey,undefined);assert.equal(db.rows.sessions.length,1);
 const duplicate=await worker.fetch(signup('NewBetaPlayer'),env);assert.equal(duplicate.headers.get('Location'),'/new/signup?error=name_taken');assert.equal(db.rows.users.length,1);
});
test('new UI signup accepts no key, and old clients sending an obsolete key remain compatible',async()=>{
 const db=memoryDatabase(),env={USE_DATABASE:cb=>cb(db),Account_Key:'unused-retired-fixture'};
 const response=await worker.fetch(signup('ModernPlayer','signup-test-password',{path:'/new/signup'}),env);assert.equal(response.status,303);assert.equal(response.headers.get('Location'),'/new/');
 const old=await worker.fetch(signup('OldClientPlayer','signup-test-password',{extra:{alphaKey:'obsolete'}}),env);assert.equal(old.headers.get('Location'),'/new/');assert.equal(db.rows.users.length,2);assert.ok(!JSON.stringify(db.rows).includes('obsolete'));
});
test('removing the alpha gate preserves name/password checks and cross-origin rejection',async()=>{
 const db=memoryDatabase(),env={USE_DATABASE:cb=>cb(db)};
 assert.equal((await worker.fetch(signup('ab'),env)).headers.get('Location'),'/new/signup?error=invalid_name');
 assert.equal((await worker.fetch(signup('ValidName','short'),env)).headers.get('Location'),'/new/signup?error=invalid_password');
 assert.equal((await worker.fetch(signup('ValidName','x'.repeat(129)),env)).headers.get('Location'),'/new/signup?error=invalid_password');
 assert.equal((await worker.fetch(signup('ValidName','valid-password',{source:'https://other.test'}),env)).status,403);assert.equal(db.rows.users?.length||0,0);
});
test('network bans still prevent account creation before password hashing or writes',async()=>{
 const request=signup('BannedNetworkPlayer'),env={MULTIPLAYER_SECRET:'isolated-network-test-secret-with-at-least-32-characters'};
 Object.defineProperty(request,'cf',{value:{colo:'TEST'}});const key=await networkKey(request,env);assert.ok(key);
 const db=memoryDatabase({networkBans:[{_id:key,key,expiresAt:null,reason:'Fixture ban'}]});
 const response=await worker.fetch(request,{...env,USE_DATABASE:cb=>cb(db)});assert.equal(response.status,403);assert.equal(db.rows.users?.length||0,0);
});
test('both signup templates lose only the alpha field and retain functioning credentials and submit controls',async()=>{
 for(const route of ['/signup','/signup/','/signup/index.html','/new/signup','/new/signup/','/new/signup/index.html']){
  const canonical=route.startsWith('/new')?'/new/signup':'/signup';
  const html=await fs.readFile(new URL('../qa/base'+canonical+'/index.html',import.meta.url),'utf8');
  const response=await socialPresentation(new Request(origin+route),new Response(html,{headers:{'Content-Type':'text/html'}}));
  const doc=new JSDOM(await response.text()).window.document,form=doc.querySelector('form[action="'+canonical+'"]');assert.ok(form);
  assert.equal(form.querySelector('[name=alphaKey]'),null);assert.equal(form.querySelector('label[for=alphaKey]'),null);assert.doesNotMatch(form.textContent,/Alpha key/);
  assert.equal(form.querySelector('[name=characterName]').required,true);assert.equal(form.querySelector('[name=password]').required,true);assert.ok(form.querySelector('button[type=submit]'));assert.equal(form.method,'post');
 }
});
