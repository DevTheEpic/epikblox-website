import {accountNameColor} from '../multiplayer-server/name-color.js';
import {bodyTypeFor} from './avatar-rig.js';
import {filteredForumText} from './forum-filter.js';
import {botNamePattern} from './username-policy.js';
import {materialFor} from '../epikblox-blank/public/avatar-materials.js';
import {readPlayerStats} from './player-stats.js';
import {canSetProfileSong, readProfileSong} from './profile-song.js';
import {accountBadges} from './account-badges.js';
import {ensureRegistrationPolicy,admitRegistration} from './registration-policy.js';

const SEQUENCE='player-ids-v1';
const transactionOptions={readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000};
export const publicProjection={username:1,usernameKey:1,playerId:1,nameColor:1,createdAt:1,
  'data.ownedItems':1,'data.bio':1,'data.joinedAt':1,'data.bodyColors':1,'data.avatarMaterial':1,'data.isAlphaUser':1,'data.isBetaUser':1,'data.equippedItems':1,'data.face':1,'data.profileSong':1};

export function publicPlayer(user) {
  const parts=['head','torso','leftarm','rightarm','leftleg','rightleg'];
  return {
    playerId:user.playerId,
    nameColor:user.nameColor || accountNameColor(user.playerId),
    bodyType:bodyTypeFor(user),
    username:user.username,
    bio:filteredForumText(String(user.data?.bio||'').slice(0,500)),
    joinedAt:user.data?.joinedAt??user.createdAt??null,
    isAlphaUser:user.data?.isAlphaUser===true,
    isBetaUser:user.data?.isBetaUser===true,
    material:materialFor(user.username,user.data?.avatarMaterial),
    equippedItems:user.data?.equippedItems||[],
    face:user.data?.face||'Smile',
    bodyColors:Object.fromEntries(Object.entries(user.data?.bodyColors||{}).filter(
      ([part,color])=>parts.includes(part)&&typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)))
  };
}

// Add public numbers without changing MongoDB IDs, sessions, or post references.
// The counter and all assignments commit together; simultaneous signups cannot
// receive the same number, and a failed signup does not consume one.
export async function ensurePlayerIds(database) {
  const users=database.collection('users');
  const counters=database.collection('counters');
  const state=await counters.findOne({_id:SEQUENCE});
  if(state?.ready&&!await users.findOne({playerId:{$exists:false}},{projection:{_id:1}}))return;

  await users.createIndex({playerId:1},{name:'unique_player_id',unique:true,
    partialFilterExpression:{playerId:{$type:'number'}}});
  await users.createIndex({createdAt:1,_id:1},{name:'players_join_order'});
  try {await counters.updateOne({_id:SEQUENCE},{$setOnInsert:{value:0,ready:false}},{upsert:true});}
  catch(error){if(error.code!==11000)throw error;}

  const session=database.client.startSession();
  try {
    await session.withTransaction(async()=>{
      // Serialize backfills and new registrations on the same counter document.
      const counter=await counters.findOneAndUpdate({_id:SEQUENCE},{$inc:{revision:1}},
        {session,returnDocument:'after'});
      const highest=await users.find({playerId:{$type:'number'}},{session,projection:{playerId:1}})
        .sort({playerId:-1}).limit(1).toArray();
      let value=Math.max(counter.value,highest[0]?.playerId||0);
      const missing=await users.find({playerId:{$exists:false}},{session,projection:{_id:1}})
        .sort({createdAt:1,_id:1}).toArray();
      for(const user of missing) {
        if(!Number.isSafeInteger(++value))throw new Error('Player number limit reached.');
        await users.updateOne({_id:user._id,playerId:{$exists:false}},{$set:{playerId:value,nameColor:accountNameColor(value)}},{session});
      }
      await counters.updateOne({_id:SEQUENCE},{$set:{value,ready:true}},{session});
    },transactionOptions);
  } finally {await session.endSession();}
}

export async function createPlayer(database,document) {
  await ensureRegistrationPolicy(database);
  await ensurePlayerIds(database);
  const session=database.client.startSession();
  try {
    return await session.withTransaction(async()=>{
      await admitRegistration(database,session);
      const counter=await database.collection('counters').findOneAndUpdate(
        {_id:SEQUENCE},{$inc:{value:1}},{session,returnDocument:'after'});
      if(!Number.isSafeInteger(counter.value)||counter.value<1)throw new Error('Invalid player number.');
      return database.collection('users').insertOne({...document,playerId:counter.value,nameColor:accountNameColor(counter.value)},{session});
    },transactionOptions);
  } finally {await session.endSession();}
}

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const validId=value=>/^[1-9][0-9]{0,14}$/.test(value)&&Number.isSafeInteger(Number(value));
export const publicMemberFilter=(now=new Date())=>({$and:[{$or:[{username:{$not:botNamePattern}},{'moderation.botNameApproved':true}]}],$or:[
  {'moderation.ban':null},
  {'moderation.ban.expiresAt':{$lte:now}}
]});

export async function handlePlayers(request,env,getSignedInUser,useDatabase) {
  if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
  const url=new URL(request.url);
  const match=url.pathname.match(/^\/api\/users\/([1-9][0-9]*)\/?$/);
  const viewer=match?await getSignedInUser(request,env):null;
  if(match&&!viewer)return reply({error:'Please log in.'},401);
  if(url.pathname!=='/api/members'&&(!match||!validId(match[1])))return reply({error:'Player not found.'},404);
  const search=(url.searchParams.get('q')||'').trim();
  const order=url.searchParams.get('sort')||'oldest';
  const after=url.searchParams.get('after')||'';
  if(!['oldest','newest','name'].includes(order)||search.length>20||
    (search&&!/^[A-Za-z0-9_]+$/.test(search))||
    (after&&!(order==='name'?/^[a-z0-9_]{3,20}$/.test(after):validId(after)))) {
    return reply({error:'Invalid member search or page.'},400);
  }
  return useDatabase(env,async database=>{
    await ensurePlayerIds(database);
    const users=database.collection('users');
    if(match) {
      const user=await users.findOne({...publicMemberFilter(),playerId:Number(match[1])},{projection:{...publicProjection,emailVerifiedAt:1}});
      if(!user)return reply({error:'Player not found.'},404);
      const [gameplayStats,profileSong]=await Promise.all([readPlayerStats(database,user),readProfileSong(database,user)]);
      const profileSongEditable=viewer.playerId===user.playerId&&canSetProfileSong(user.username);
      return reply({player:{...publicPlayer(user),badges:accountBadges(user)},stats:{topics:0,replies:0},gameplayStats,profileSong,profileSongEditable,recentTopics:[]});
    }
    const filter={...publicMemberFilter(),...(search?{usernameKey:{$regex:'^'+search.toLowerCase()}}:{})};
    const pageFilter={...filter};
    const direction=order==='newest'?-1:1;
    const field=order==='name'?'usernameKey':'playerId';
    if(after)pageFilter[field]={...(pageFilter[field]||{}),[direction===1?'$gt':'$lt']:order==='name'?after:Number(after)};
    const [rows,total]=await Promise.all([
      users.find(pageFilter,{projection:publicProjection}).sort({[field]:direction}).limit(25).toArray(),
      users.countDocuments(filter)
    ]);
    return reply({members:rows.slice(0,24).map(publicPlayer),total,
      nextCursor:rows.length>24?String(rows[23][field]):null});
  });
}
