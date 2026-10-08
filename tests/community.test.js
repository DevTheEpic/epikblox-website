import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {ensurePlayerIds,createPlayer,handlePlayers} from '../src/players.js';
import {handleForums} from '../src/forums.js';
import worker from '../src/worker.js';
import {memoryDatabase} from './helpers/memory-database.js';
const origin='https://epikblox.test';
const oid=n=>new ObjectId(n.toString(16).padStart(24,'0'));
const user=(n,name='Player'+n)=>({_id:oid(n),username:name,usernameKey:name.toLowerCase(),createdAt:new Date(2020,0,n),password:{hash:'PRIVATE_HASH'},data:{bobux:123,joinedAt:new Date(2020,0,n),isAlphaUser:true}});
function harness(db,signedIn=true){const auth=async()=>signedIn?db.rows.users[0]:null;const useDatabase=async(_,callback)=>callback(db);return async(path,body,requestOrigin=origin)=>{
  const request=new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await (path.startsWith('/api/forums')?handleForums:handlePlayers)(request,{},auth,useDatabase);
  return {status:response.status,data:await response.json()};
};}

test('player numbers follow join order, preserve references, survive reruns, and serialize signups',async()=>{
  const original=[user(3),user(1),user(2)];const db=memoryDatabase({users:original,sessions:[{userId:oid(2)}]});
  await Promise.all([ensurePlayerIds(db),ensurePlayerIds(db)]);
  for(const row of db.rows.users)assert.equal(row.playerId,Number.parseInt(String(row._id),16));
  assert.equal(String(db.rows.sessions[0].userId),String(oid(2)));
  assert.deepEqual(db.rows.users.map(({playerId,...rest})=>rest),original);
  await Promise.all(Array.from({length:8},(_,n)=>createPlayer(db,user(4+n))));
  assert.deepEqual(db.rows.users.map(row=>row.playerId).sort((a,b)=>a-b),Array.from({length:11},(_,n)=>n+1));
  await ensurePlayerIds(db);assert.equal(db.rows.counters[0].value,11);
  await assert.rejects(()=>createPlayer(db,user(30,'Player1')),error=>error.code===11000);
  assert.equal(db.rows.counters[0].value,11,'duplicate username must roll back its allocation');
  await createPlayer(db,user(30,'NextPlayer'));assert.equal(db.rows.users.at(-1).playerId,12);
  assert.ok(db.indexes.some(index=>index.options.unique&&index.spec.playerId===1));
});

test('an interrupted backfill rolls back all user assignments and recovers',async()=>{
  const db=memoryDatabase({users:[user(2),user(1),user(3)]});let count=0;
  db.failWrite=(name,update)=>{if(name==='users'&&update.$set?.playerId&&++count===2)throw new Error('Interrupted fixture transaction');};
  await assert.rejects(()=>ensurePlayerIds(db),/Interrupted/);
  assert.ok(db.rows.users.every(row=>row.playerId===undefined));assert.equal(db.rows.counters[0].value,0);
  db.failWrite=null;await ensurePlayerIds(db);assert.equal(db.rows.users[0].playerId,2);
});

test('member search, sort, pagination and profiles expose only public player information',async()=>{
  const db=memoryDatabase({users:Array.from({length:29},(_,i)=>user(i+1))});const api=harness(db);
  const first=await api('/api/members');assert.equal(first.status,200);assert.equal(first.data.members.length,24);assert.equal(first.data.total,29);
  const second=await api('/api/members?after='+first.data.nextCursor);assert.deepEqual(second.data.members.map(m=>m.playerId),[25,26,27,28,29]);
  const newest=await api('/api/members?sort=newest');assert.equal(newest.data.members[0].playerId,29);
  const search=await api('/api/members?q=player2&sort=name');assert.equal(search.data.total,11);assert.equal(search.data.members[0].username,'Player2');
  const profile=await api('/api/users/1');assert.equal(profile.status,200);assert.equal(profile.data.player.playerId,1);
  assert.equal(profile.data.stats.replies,0);assert.ok(!JSON.stringify(profile.data).includes('PRIVATE_HASH'));assert.ok(!JSON.stringify(profile.data).includes('bobux'));
  assert.equal((await api('/api/users/999')).status,404);assert.equal((await api('/api/members?q=%5B')).status,400);
  assert.equal((await harness(db,false)('/api/users/1')).status,401);
});

test('another player profile shows only earned badges and keeps email and authentication data private',async()=>{
  const first=user(1),second={...user(2),email:'private@example.test',emailKey:'private@example.test',emailVerifiedAt:new Date('2026-10-01'),twoFactor:{secret:'PRIVATE_TOTP'},data:{...user(2).data}},third={...user(3),data:{isAlphaUser:false}};
  const db=memoryDatabase({users:[first,second,third]}),api=harness(db);
  const profile=await api('/api/users/2');assert.equal(profile.status,200);
  assert.deepEqual(profile.data.player.badges.map(b=>b.id),['alpha-tester','email-verified']);
  for(const badge of profile.data.player.badges){assert.match(badge.image,/^\/assets\/badges\//);assert.ok(badge.name&&badge.description);}
  assert.equal(profile.data.player.badges[1].image,'/assets/badges/email-verified.webp');
  const serialized=JSON.stringify(profile.data);for(const value of ['private@example.test','PRIVATE_TOTP','PRIVATE_HASH','emailVerifiedAt','emailKey','twoFactor'])assert.ok(!serialized.includes(value),value);
  assert.deepEqual((await api('/api/users/1')).data.player.badges.map(b=>b.id),['alpha-tester']);
  assert.deepEqual((await api('/api/users/3')).data.player.badges,[]);
  db.rows.users[1].emailVerifiedAt=null;
  assert.deepEqual((await api('/api/users/2')).data.player.badges.map(b=>b.id),['alpha-tester'],'removing email verification removes its badge immediately');
});

test('legacy topics appear in General, new topics use validated sections and linked authors',async()=>{
  const db=memoryDatabase({users:[user(1)],forum_topics:[{_id:oid(50),authorId:oid(1),title:'Old topic',body:'Kept intact',createdAt:new Date()}]});const api=harness(db);
  const index=await api('/api/forums?section=general');assert.equal(index.status,200);assert.equal(index.data.topics[0].section,'general');assert.equal(index.data.topics[0].author.playerId,1);
  const created=await api('/api/forums',{title:'My creation',body:'A new tower',section:'creations'});assert.equal(created.status,201);
  const creations=await api('/api/forums?section=creations');assert.equal(creations.data.topics.length,1);assert.equal(creations.data.sections.find(s=>s.id==='general').topics,1);
  assert.equal((await api('/api/forums',{title:'Bad section',body:'Test',section:'admin'})).status,400);
  assert.equal((await api('/api/forums',{title:'Fake author',body:'Test',authorId:'other'})).status,400);
  assert.equal((await api('/api/forums',{title:'Cross-site',body:'Test'},'https://other.test')).status,403);
  assert.equal((await harness(db,false)('/api/forums')).status,200);
});

test('a long topic opens at its real latest replies and pages backward without gaps',async()=>{
  const topicId=oid(100);const db=memoryDatabase({users:[user(1)],forum_topics:[{_id:topicId,authorId:oid(1),title:'Long topic',body:'Start',section:'help',createdAt:new Date()}],
    forum_posts:Array.from({length:47},(_,n)=>({_id:oid(101+n),topicId,authorId:oid(1),body:'Reply '+(n+1),createdAt:new Date(2020,1,n+1)}))});
  const api=harness(db);let page=await api('/api/forums/'+topicId+'?tail=1');assert.equal(page.status,200);assert.equal(page.data.replyCount,47);
  assert.equal(page.data.posts[0].body,'Reply 28');assert.equal(page.data.posts.at(-1).body,'Reply 47');
  let all=page.data.posts;
  while(page.data.previous){page=await api('/api/forums/'+topicId+'?before='+page.data.previous);all=[...page.data.posts,...all];}
  assert.deepEqual(all.map(post=>post.body),Array.from({length:47},(_,n)=>'Reply '+(n+1)));
  const reply=await api('/api/forums/'+topicId,{body:'Newest reply'});assert.equal(reply.status,201);
  const latest=await api('/api/forums/'+topicId+'?tail=1');assert.equal(latest.data.posts.at(-1).body,'Newest reply');
  assert.equal((await api('/api/forums/'+topicId,{body:'Too fast'})).status,429);
});

test('profile URLs serve the profile page and private APIs still require a session',async()=>{
  let served;const db=memoryDatabase({users:[{...user(12),playerId:12}]});
  const response=await worker.fetch(new Request(origin+'/users/12'),{USE_DATABASE:cb=>cb(db),ASSETS:{async fetch(request){served=new URL(request.url).pathname;return new Response('profile');}}});
  assert.equal(response.status,200);assert.equal(served,'/users/');
  for(const path of ['/api/users/12'])assert.equal((await worker.fetch(new Request(origin+path),{})).status,401);
});

test('active bans disappear from member search, counts and profiles, while expired bans stay visible',async()=>{
 const db=memoryDatabase({users:Array.from({length:30},(_,i)=>({...user(i+1),playerId:i+1}))});
 const ban=expiresAt=>({reason:'Fixture ban',note:'Private moderator note',issuedAt:new Date(),expiresAt});
 db.rows.users[1].moderation={ban:ban(null)};
 db.rows.users[2].moderation={ban:ban(new Date(Date.now()+60000))};
 db.rows.users[3].moderation={ban:ban(new Date(Date.now()-1000))};
 const api=harness(db);
 for(const sort of ['oldest','newest','name']){
  const first=await api('/api/members?sort='+sort);assert.equal(first.data.total,28);assert.equal(first.data.members.length,24);
  const second=await api('/api/members?sort='+sort+'&after='+first.data.nextCursor);
  const ids=[...first.data.members,...second.data.members].map(p=>p.playerId);
  assert.equal(ids.length,28);assert(!ids.includes(2));assert(!ids.includes(3));assert(ids.includes(4));
 }
 const search=await api('/api/members?q=player2');assert.equal(search.data.total,10);assert(!search.data.members.some(p=>p.playerId===2));
 for(const id of [2,3])assert.equal((await api('/api/users/'+id)).status,404);
 assert.equal((await api('/api/users/4')).status,200);
 const env={USE_DATABASE:cb=>cb(db),ASSETS:{fetch:()=>new Response('profile')}};
 for(const method of ['GET','HEAD'])for(const id of [2,3,999]){
  const response=await worker.fetch(new Request(origin+'/users/'+id+'/',{method}),env);
  assert.equal(response.headers.get('Location'),'/404');assert.equal(response.headers.get('Cache-Control'),'no-store');
 }
 assert.equal((await worker.fetch(new Request(origin+'/404'),env)).status,404);
 db.rows.users[1].moderation.ban=null;
 assert.equal((await api('/api/users/2')).status,200);
 assert.equal((await worker.fetch(new Request(origin+'/users/2'),env)).status,200);
});

test('guests can read forum sections and members; all posting is filtered and authenticated',async()=>{
 const topicId=oid(70),db=memoryDatabase({users:[user(1)],forum_topics:[{_id:topicId,authorId:oid(1),title:'Old fuck topic',body:'f u c k',section:'general',createdAt:new Date()}]});
 const guest=harness(db,false),signed=harness(db);
 assert.equal((await guest('/api/members')).status,200);
 const read=await guest('/api/forums/'+topicId+'?tail=1');assert.equal(read.status,200);assert.equal(read.data.topic.body,'#######');assert.equal(read.data.topic.title,'Old #### topic');
 assert.equal((await guest('/api/forums',{title:'Hello',body:'Hello'})).status,401);
 assert.equal((await guest('/api/forums/'+topicId,{body:'Hello'})).status,401);
 const created=await signed('/api/forums',{title:'f u c k',body:'Hello heyfuckifjdjdjfjfshit friend'});assert.equal(created.status,201);
 const stored=db.rows.forum_topics.find(row=>String(row._id)===created.data.topicId);assert.equal(stored.title,'#######');assert.equal(stored.body,'Hello ##################### friend');
 assert.equal((await signed('/api/forums/'+topicId,{body:'%66uck'})).status,429,'masking must not bypass posting limits');
 db.rows.forum_cooldowns[0].until=new Date(0);
 assert.equal((await signed('/api/forums/'+topicId,{body:'kcuf and dfhuscak'})).status,201);
 assert.equal(db.rows.forum_posts[0].body,'#### and ########');
 const posted=await guest('/api/forums/'+topicId+'?tail=1');assert.equal(posted.data.posts[0].body,'#### and ########');
 const profile=await signed('/api/users/1');assert.equal(profile.data.recentTopics.find(row=>row.id===created.data.topicId).title,'#######');
 db.rows.forum_cooldowns[0].until=new Date(0);
 assert.equal((await signed('/api/forums',{title:'Classic castle',body:'Grass and brick blocks'})).status,201);
});

test('public browsing does not redirect or require database access',async()=>{
 for(const path of ['/','/index.html','/games','/forums','/members']) {
  const response=await worker.fetch(new Request(origin+path),{ASSETS:{fetch:async()=>new Response('public page')}});
  assert.equal(response.status,200,path);assert.equal(response.headers.get('location'),null);
 }
 assert.equal((await worker.fetch(new Request(origin+'/play/buildings/'),{})).headers.get('location'),'/games');
});
