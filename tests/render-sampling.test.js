import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePageRequest} from '../src/not-found.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {samplePhase,createSampleRig} from '../epikblox-blank/public/sample-kernel.js';
import {Box3,Vector3} from 'three';
test('profile phases pan first, then degrade and stretch, and finally black out',()=>{
 assert.equal(samplePhase(0).turn,0);assert.equal(samplePhase(6.5).turn,1);
 assert.equal(samplePhase(7).pressure,0);assert.equal(samplePhase(8).stretch,0);
 assert.equal(samplePhase(12.8).pressure,1);assert.equal(samplePhase(14).stretch,1);
 assert.equal(samplePhase(14).black,0);assert.equal(samplePhase(14.35).black,1);
 const rig=createSampleRig(),normal=new Box3().setFromObject(rig.root).getSize(new Vector3());
 rig.update(14);const final=new Box3().setFromObject(rig.root).getSize(new Vector3());assert(final.y>normal.y*4);rig.dispose();
});
test('403 exit serves its error page with the correct status for GET and HEAD',async()=>{
 const env={ASSETS:{fetch:async request=>new Response(request.method==='HEAD'?null:'<h1>Access denied</h1>')}};
 for(const method of ['GET','HEAD']){const response=await handlePageRequest(new Request('https://epik.test/403',{method}),env);assert.equal(response.status,403);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(await response.text(),method==='HEAD'?'':'<h1>Access denied</h1>');}
 const response=await handlePageRequest(new Request('https://epik.test/404'),env);assert.equal(response.status,404);
});
test('only the server-issued account number enters the signed multiplayer ticket',async()=>{
 const response=await handleMultiplayerTicket(new Request('https://epik.test/api/multiplayer-ticket',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},body:JSON.stringify({playerId:4,name:'Bustus'})}),{MULTIPLAYER_SECRET:'x'.repeat(40),MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},async()=>({_id:'fixture',username:'Fixture',playerId:30,data:{}}));
 const {token}=await response.json(),payload=JSON.parse(Buffer.from(token.split('.')[0],'base64url'));
 assert.equal(payload.playerId,30);assert.equal(payload.name,'Fixture');
});
