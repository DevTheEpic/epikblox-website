import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import worker from '../src/worker.js';
import {handleAppeals,handleAdminAppeals} from '../src/appeals.js';
import {activeBan,banPage} from '../src/moderation.js';
import {networkKey,setNetworkBan,findNetworkBan} from '../src/network-bans.js';
import {applyAccountNetwork} from '../src/account-access.js';
import {isBotCandidate} from '../src/bot-cleanup.js';
import {publicMemberFilter} from '../src/players.js';
import {memoryDatabase} from './helpers/memory-database.js';

const origin='https://epik.test',env={MULTIPLAYER_SECRET:'appeal-network-test-secret-'.repeat(3)};
const account=(username,playerId,moderation={})=>({_id:new ObjectId(),username,usernameKey:username.toLowerCase(),playerId,moderation});
const owner=account('Bustus',4),coowner=account('Kaynem12',72),mod=account('Reviewer',12,{permissions:['ban','unban']}),other=account('OtherReviewer',13,{permissions:['unban']});
const ban=()=>({reason:'Assumed bot',note:'Review needed',issuedAt:new Date(Date.now()-60000),expiresAt:null,by:12});
const use=db=>(_,fn)=>fn(db);
function req(path='/api/appeals',body,options={}){
 const request=new Request(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.8',...options.headers},...(body?{body:JSON.stringify(body)}:{})});
 if(options.trusted!==false)Object.defineProperty(request,'cf',{value:{colo:'TEST'}});return request;
}
const submit=(db,user,body={kind:'account',message:'I am a real player. Please review my account.'},options)=>handleAppeals(req('/api/appeals',body,options),env,async()=>user,use(db));
const read=(db,user,options)=>handleAppeals(req('/api/appeals',undefined,options),env,async()=>user,use(db));
const review=(db,actor,id,action,note='Reviewed the evidence and corrected this restriction.')=>handleAdminAppeals(req('/api/admin/appeals/action',{id,action,...(['approve','deny'].includes(action)?{note}:{})}),env,async()=>actor,use(db),async()=>true);
async function setup(username='Player'){
 const target=account(username,100,{ban:ban()}),key=await networkKey(req(),env);target.networkKeys=[key];
 const db=memoryDatabase({users:[owner,coowner,mod,other,target]});await setNetworkBan(db,target,target.moderation.ban);
 return {db,target,key};
}

test('account appeals require an independent assigned reviewer, preserve bans pending review, and approve atomically',async()=>{
 const {db,target,key}=await setup();
 const result=await submit(db,target);assert.equal(result.status,200);const {appeal}=await result.json();
 assert.ok(activeBan(target));assert.match(await banPage(target).text(),/href="\/appeals"/);
 assert.equal((await (await submit(db,target)).json()).duplicate,true);assert.equal(db.rows.appeals.length,1);
 assert.equal((await (await read(db,other)).json()).appeals.length,0);
 assert.equal((await review(db,mod,appeal.id,'claim')).status,403,'the banning moderator cannot review');
 assert.equal((await review(db,owner,appeal.id,'approve')).status,409,'claim required');
 assert.equal((await review(db,other,appeal.id,'claim')).status,200);
 assert.equal((await review(db,coowner,appeal.id,'claim')).status,200,'owner can reassign a stuck case');
 assert.equal((await review(db,other,appeal.id,'approve')).status,409);
 assert.equal((await review(db,coowner,appeal.id,'approve')).status,200);
 const current=await db.collection('users').findOne({_id:target._id});assert.equal(activeBan(current),null);assert.equal(await findNetworkBan(db,[key]),null);
 const mine=await (await read(db,current)).json();assert.equal(mine.appeals[0].status,'approved');assert.equal(mine.appeals[0].reviewer,'Kaynem12');
 assert.equal((await review(db,owner,appeal.id,'deny')).status,409);assert.ok(db.rows.moderation_log.some(row=>row.action==='appeal-approve'));
});

test('approved false bot-name bans stay removed from policy checks, cleanup and public profile filtering',async()=>{
 const {db,target}=await setup('RealRobotFan');
 const {appeal}=await (await submit(db,target)).json();
 assert.equal((await review(db,mod,appeal.id,'claim')).status,403,'manual bans under the bot rule still need an independent reviewer');
 await review(db,owner,appeal.id,'claim');
 assert.equal((await review(db,owner,appeal.id,'approve')).status,200);
 const current=await db.collection('users').findOne({_id:target._id});
 assert.equal(current.moderation.botNameApproved,true);assert.equal(activeBan(current),null);assert.equal(isBotCandidate(current),false);
 assert.equal(activeBan(await applyAccountNetwork(req(),env,db,current)),null);
 assert.ok(await db.collection('users').findOne({...publicMemberFilter(),_id:target._id}));
 assert.equal(activeBan(account('UnreviewedBot',101)).policy,'bot-name','other bot rules are unchanged');
});

test('guest IP appeals stay private, lift only the reviewed network and cannot be recreated by the same account ban',async()=>{
 const {db,target,key}=await setup();
 const initial=await read(db,null),cookie=initial.headers.get('Set-Cookie');assert.match(cookie,/HttpOnly; SameSite=Strict/);
 const options={headers:{Cookie:cookie.split(';')[0]}};
 const before=await initial.json();assert.deepEqual(before.ip,{active:true});assert.equal(before.signedIn,false);
 const result=await submit(db,null,{kind:'ip',message:'This is a shared connection and I did not cause the ban.'},options);const {appeal}=await result.json();assert.equal(result.status,200);
 assert.equal((await (await read(db,null)).json()).appeals.length,0,'another guest on this IP cannot read the message');
 assert.equal((await submit(db,null,{kind:'ip',message:'Another browser from the same IP.'})).status,409,'duplicate network cases do not flood the queue');
 assert.equal((await review(db,mod,appeal.id,'claim')).status,403);
 await review(db,owner,appeal.id,'claim');assert.equal((await review(db,owner,appeal.id,'approve')).status,200);
 assert.equal(await findNetworkBan(db,[key]),null);assert.ok(activeBan(await db.collection('users').findOne({_id:target._id})),'source account remains banned');
 await applyAccountNetwork(req(),env,db,await db.collection('users').findOne({_id:target._id}));assert.equal(await findNetworkBan(db,[key]),null,'same ban must not recreate the approved IP restriction');
 const mine=await (await read(db,null,options)).json();assert.equal(mine.appeals[0].status,'approved');assert.equal(mine.ip,null);
 assert.doesNotMatch(JSON.stringify(mine),new RegExp(key+'|networkKey|sourceId|203.0.113'));
 await setNetworkBan(db,target,{...ban(),issuedAt:new Date(),reason:'A separate new ban'});assert.ok(await findNetworkBan(db,[key]),'approval does not exempt a new ban');
});

test('denied appeals retain the ban and show the decision only to their submitter',async()=>{
 const {db,target}=await setup(),{appeal}=await (await submit(db,target)).json();
 await review(db,owner,appeal.id,'claim');assert.equal((await review(db,owner,appeal.id,'deny','The reviewed evidence supports the original restriction.')).status,200);
 assert.ok(activeBan(await db.collection('users').findOne({_id:target._id})));
 const data=await (await read(db,target)).json();assert.equal(data.appeals[0].status,'denied');assert.match(data.appeals[0].decision,/evidence/);
 assert.equal((await (await submit(db,target)).json()).duplicate,true);
});

test('the oldest-first queue exposes all sixty appeals with paging, filters, assignments and overdue counts',async()=>{
 const rows=Array.from({length:60},(_,i)=>({_id:(i+1).toString(16).padStart(64,'0'),kind:i%2?'ip':'account',status:'open',username:'Player'+i,createdAt:new Date(Date.now()-(100-i)*3600000),message:'Please review this ban.',networkRefs:[],reviewerId:null}));
 const db=memoryDatabase({users:[owner,other],appeals:rows}),found=[];let next='';
 do{
  const response=await handleAdminAppeals(req('/api/admin/appeals'+(next?'?after='+next:'')),env,async()=>owner,use(db));const data=await response.json();
  assert.equal(data.openCount,60);assert.ok(data.overdueCount>=53);assert.ok(data.appeals.length<=25);found.push(...data.appeals.map(r=>r.id));next=data.next;
 }while(next);
 assert.deepEqual(found,rows.map(r=>r._id));
 const onlyIP=await (await handleAdminAppeals(req('/api/admin/appeals?kind=ip'),env,async()=>owner,use(db))).json();assert.ok(onlyIP.appeals.every(r=>r.kind==='ip'));
 assert.equal((await review(db,other,rows[0]._id,'claim')).status,200);
 assert.equal((await review(db,other,rows[0]._id,'release')).status,200);
 assert.equal(db.rows.appeals[0].reviewerId,null);
});

test('newer bans, removed reviewer permissions, write failures and simultaneous decisions cannot accidentally unban',async()=>{
 const {db,target,key}=await setup(),{appeal}=await (await submit(db,target)).json();await review(db,owner,appeal.id,'claim');
 const newer={...ban(),reason:'New separate incident',issuedAt:new Date()};await db.collection('users').updateOne({_id:target._id},{$set:{'moderation.ban':newer}});
 assert.equal((await review(db,owner,appeal.id,'approve')).status,409);
 await db.collection('users').updateOne({_id:target._id},{$set:{'moderation.ban':target.moderation.ban}});
 db.failWrite=name=>{if(name==='moderation_log')throw Error('write failed');};
 await assert.rejects(review(db,owner,appeal.id,'approve'),/write failed/);
 assert.ok(activeBan(await db.collection('users').findOne({_id:target._id})));assert.ok(await findNetworkBan(db,[key]));assert.equal(db.rows.appeals[0].status,'open');
 db.failWrite=null;const results=await Promise.all([review(db,owner,appeal.id,'approve'),review(db,owner,appeal.id,'approve')]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const setup2=await setup();const second=(await (await submit(setup2.db,setup2.target)).json()).appeal;await review(setup2.db,other,second.id,'claim');
 await setup2.db.collection('users').updateOne({_id:other._id},{$set:{'moderation.permissions':[]}});assert.equal((await review(setup2.db,other,second.id,'approve')).status,403);
});

test('submission rejects forged IPs, unauthenticated account claims, cross-origin posts and hostile fields',async()=>{
 const {db,target}=await setup();
 assert.equal((await submit(db,null)).status,401);
 assert.equal((await submit(db,null,{kind:'ip',message:'Please review this IP ban.'},{trusted:false})).status,409);
 assert.equal((await submit(db,target,undefined,{headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal((await submit(db,target,{kind:'account',message:'Please review this ban.',playerId:4})).status,400);
 assert.equal((await submit(db,target,{kind:'account',message:'x'.repeat(9000)})).status,400);
 assert.equal((await handleAdminAppeals(req('/api/admin/appeals'),env,async()=>target,use(db))).status,403);
 assert.equal(db.rows.appeals?.length||0,0);
});

test('real Worker routes allow banned users to appeal without reopening normal APIs or game access',async()=>{
 const {db,target}=await setup(),token='s'.repeat(43),digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 await db.collection('sessions').insertOne({tokenHash:Buffer.from(digest).toString('base64url'),userId:target._id,expiresAt:new Date(Date.now()+60000)});
 const context={...env,USE_DATABASE:fn=>fn(db),ASSETS:{fetch:()=>new Response('asset')}},options={headers:{Cookie:'__Host-epikblox_session='+token}};
 const page=await worker.fetch(req('/appeals',undefined,options),context);assert.equal(page.status,200);assert.match(await page.text(),/appeal-form/);
 const pending=await worker.fetch(req('/api/appeals',{kind:'account',message:'I was wrongly marked as a bot. Please review.'},options),context);assert.equal(pending.status,200);
 assert.equal((await worker.fetch(req('/api/me',undefined,options),context)).status,403);
 assert.equal((await worker.fetch(req('/api/multiplayer-ticket',{},options),context)).status,403);
 assert.equal((await worker.fetch(req('/api/appeals',undefined,options),context)).status,200);
});
