import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePlayerReports} from '../src/player-reports.js';
import {memoryDatabase} from './helpers/memory-database.js';
const reporter={_id:'a',playerId:7,username:'Example'},target={_id:'b',playerId:8,username:'Other'},owner={playerId:4,username:'Bustus'},body={playerId:8,reason:'Bullying',note:'Example report.',gameId:'crossroads'};
function fixture(seed={}){const db=memoryDatabase({users:[reporter,target],...seed});const call=(user=reporter,input=body,path='/api/player-reports',origin='https://epik.test')=>handlePlayerReports(new Request('https://epik.test'+path,{method:input?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json'},...(input?{body:JSON.stringify(input)}:{})}),{},async()=>user,(_,fn)=>fn(db));return {db,call};}
test('reports enforce authentication, origin, field bounds, permissions and per-player rate limits',async()=>{
 const {db,call}=fixture();assert.equal((await call(null)).status,401);assert.equal((await call(reporter,body,undefined,'https://evil.test')).status,403);
 for(const input of [{...body,playerId:7},{...body,playerId:'8'},{...body,note:'x'.repeat(1001)},{...body,reason:'ban now'}])assert.equal((await call(reporter,input)).status,400);
 assert.equal((await call(reporter,null,'/api/admin/player-reports')).status,403);
 assert.equal((await call({...reporter,moderation:{ban:{expiresAt:null}}})).status,403);
 for(let i=0;i<3;i++)assert.equal((await call()).status,201);assert.equal((await call()).status,429);assert.equal(db.rows.playerReports.length,3);
 const id=db.rows.playerReports[0]._id,readonly={...reporter,moderation:{permissions:['history']}};
 assert.equal((await call(readonly,null,'/api/admin/player-reports')).status,200);assert.equal((await call(readonly,{id,action:'resolve'},'/api/admin/player-reports')).status,403);
 assert.equal((await call(owner,{id,action:'resolve'},'/api/admin/player-reports')).status,200);assert.equal((await call(owner,{id,action:'resolve'},'/api/admin/player-reports')).status,409);
 assert.equal(db.rows.playerReports.find(r=>r._id===id).reviewerId,4);
});
test('moderator queue includes every waiting report with stable oldest-first pagination',async()=>{
 const records=Array.from({length:56},(_,i)=>({_id:crypto.randomUUID(),createdAt:new Date(1700000000000+Math.floor(i/2)),status:'open',reporterId:7,playerId:8,note:String(i)})),{call}=fixture({playerReports:records});
 const first=await (await call(owner,null,'/api/admin/player-reports')).json();assert.equal(first.reports.length,50);assert.ok(first.next);
 const second=await (await call(owner,null,'/api/admin/player-reports?after='+encodeURIComponent(first.next))).json();assert.equal(second.reports.length,6);assert.equal(second.next,null);assert.equal(new Set([...first.reports,...second.reports].map(r=>r.id)).size,56);
 assert.equal((await call(owner,null,'/api/admin/player-reports?after=invalid')).status,400);
});
