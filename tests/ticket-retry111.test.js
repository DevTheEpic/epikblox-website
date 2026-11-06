import test from'node:test';import assert from'node:assert/strict';import{createHmac}from'node:crypto';import{createTicketVerifier}from'../multiplayer-server/join-tickets.js';
test('cached exact join can revalidate a consumed ticket, but normal replay, expiry and tampering fail',t=>{
 const secret='isolated-secret-long-enough-for-test',now=Date.now(),data={sub:'fixture',name:'Fixture',aud:'epikblox-test',gameId:'crossroads',iat:Math.floor(now/1000),exp:Math.floor(now/1000)+60,jti:'retry111',colors:Object.fromEntries(['head','torso','leftarm','rightarm','leftleg','rightleg'].map(x=>[x,'#aaaaaa']))};
 const body=Buffer.from(JSON.stringify(data)).toString('base64url'),token=body+'.'+createHmac('sha256',secret).update(body).digest('base64url'),verify=createTicketVerifier({secret,usedTickets:new Map(),hasGame:g=>g==='crossroads'});
 assert.equal(verify(token).id,'fixture');assert.throws(()=>verify(token));assert.equal(verify(token,false,false,true).id,'fixture');assert.throws(()=>verify(token+'x',false,false,true));
 t.mock.method(Date,'now',()=>now+61000);assert.throws(()=>verify(token,false,false,true));
});
