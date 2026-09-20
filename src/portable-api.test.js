import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePortableRequest} from './portable-api.js';
const base='https://epikblox.test/api/portable';
const token='a'.repeat(43);
const make=(input,headers={})=>new Request(base,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(input)});
test('portable API ignores ambient cookies and preserves authorization boundaries',async()=>{
 let seen;
 const response=await handlePortableRequest(make({path:'/api/me'},{Cookie:'__Host-epikblox_session='+token,Origin:'null'}),r=>{seen=r;return Response.json({loggedIn:false});});
 assert.equal(seen.headers.get('Cookie'),null);assert.equal(response.headers.get('Access-Control-Allow-Credentials'),null);
 assert.equal(response.headers.get('Access-Control-Allow-Origin'),'*');
 assert.equal(JSON.parse((await response.json()).body).loggedIn,false);
});
test('explicit bearer reaches existing session validation without accepting arbitrary headers',async()=>{
 let seen;
 await handlePortableRequest(make({path:'/api/avatar',method:'POST',body:'{}',headers:{Cookie:'bad'}},{Authorization:'Bearer '+token}),r=>{seen=r;return Response.json({saved:true});});
 assert.equal(seen.headers.get('Cookie'),'__Host-epikblox_session='+token);
 assert.equal(seen.headers.get('Origin'),'https://epikblox.test');assert.equal(await seen.text(),'{}');
});
test('rejects unsupported routes, external URLs, malformed authorization, and oversized bodies',async()=>{
 const noDispatch=()=>{throw new Error('Should not dispatch');};
 for(const path of ['//evil.test/api/me','/api/portable','/admin','https://evil.test'])assert.equal((await handlePortableRequest(make({path}),noDispatch)).status,400);
 assert.equal((await handlePortableRequest(make({path:'/api/me'},{Authorization:'Bearer forged'}),noDispatch)).status,401);
 assert.equal((await handlePortableRequest(make({path:'/login',method:'POST',body:'a'.repeat(65536)}),noDispatch)).status,400);
});
test('new login sessions are returned without exposing Set-Cookie or changing browser cookies',async()=>{
 const response=await handlePortableRequest(make({path:'/login',method:'POST',contentType:'application/x-www-form-urlencoded',body:'username=Player'}),()=>new Response(null,{status:303,headers:{Location:'/', 'Set-Cookie':'__Host-epikblox_session='+token+'; Path=/; HttpOnly; Secure'}}));
 const body=await response.json();assert.equal(body.session,token);assert.equal(body.headers.Location,'/');
 assert.equal(response.headers.get('Set-Cookie'),null);assert.equal(body.headers['Set-Cookie'],undefined);
});
test('CORS preflight requires no session and does not invoke the database',async()=>{
 const response=await handlePortableRequest(new Request(base,{method:'OPTIONS',headers:{Origin:'null'}}),()=>{throw new Error();});
 assert.equal(response.status,204);assert(response.headers.get('Access-Control-Allow-Headers').includes('Authorization'));
});
