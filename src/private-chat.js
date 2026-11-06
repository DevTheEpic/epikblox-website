import {inputOf} from './account-email.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {filteredForumText} from './forum-filter.js';
import {publicMemberFilter} from './players.js';
import {acceptedPolicy} from './community-policy.js';
import {activeBan} from './moderation.js';
import {friendPair,socialFriends} from './social-friends.js';

const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const validId=n=>Number.isSafeInteger(n)&&n>0;
const validCursor=n=>Number.isSafeInteger(n)&&n>=0;
const messageView=m=>({sequence:m.sequence,senderId:m.senderId,text:filteredForumText(m.text),createdAt:m.createdAt});
async function setup(db){await ensureDatabaseSetup(db,'private-chat-v1',()=>Promise.all([
  db.collection('chatMessages').createIndex({pair:1,sequence:1},{unique:true,name:'chat_thread_sequence'}),
  db.collection('chatMessages').createIndex({senderId:1,clientId:1},{unique:true,name:'chat_send_once'}),
  db.collection('chatThreads').createIndex({members:1},{name:'chat_thread_members'}),
  db.collection('chatBlocks').createIndex({members:1},{name:'chat_block_members'}),
  db.collection('chatAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'chat_rate_expiry'})
]));}
async function allowed(db,me,other,session){
  const options=session?{session}:{};
  const friend=await db.collection('friendships').findOne({_id:friendPair(me,other),status:'accepted',members:me},options);
  if(!friend||!friend.members.includes(other))return 'Only accepted friends can use this conversation.';
  if(!await db.collection('users').findOne({...publicMemberFilter(),playerId:other},options))return 'This player is unavailable.';
  if(await db.collection('chatBlocks').findOne({pair:friendPair(me,other)},options))return 'This conversation is blocked.';
  return null;
}

export async function handlePrivateChat(request,env,getUser,useDatabase){
  const url=new URL(request.url),path=url.pathname;
  const read=path==='/api/social'||path==='/api/chat';
  if(!['/api/social','/api/chat','/api/chat/send','/api/chat/read','/api/chat/block'].includes(path))return reply({error:'Not found.'},404);
  if(request.method!==(read?'GET':'POST'))return reply({error:'Method not allowed.'},405);
  if(!read&&request.headers.get('Origin')!==url.origin)return reply({error:'Forbidden.'},403);
  const user=await getUser(request,env);if(!validId(user?.playerId))return reply({error:'Log in to chat.'},401);
  if(activeBan(user))return reply({error:'Chat is unavailable while this account is banned.'},403);
  if(path!=='/api/social'&&!acceptedPolicy(user))return reply({error:'Review the updated Terms in Settings before chatting.'},403);
  let input={};
  if(!read){
    if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
    try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized message.'},400);}
  }
  const other=read?Number(url.searchParams.get('playerId')):input.playerId;
  if(path!=='/api/social'&&(!validId(other)||other===user.playerId))return reply({error:'Choose a friend.'},400);
  if(path==='/api/chat/send'&&(typeof input.text!=='string'||!input.text.trim()||input.text.length>500||!/^[-a-f0-9]{36}$/.test(input.clientId||'')))return reply({error:'Enter a message of 1–500 characters.'},400);
  if(path==='/api/chat/read'&&!validCursor(input.sequence))return reply({error:'Invalid message.'},400);
  if(path==='/api/chat/block'&&typeof input.blocked!=='boolean')return reply({error:'Invalid block setting.'},400);
  const after=Number(url.searchParams.get('after')||0),before=Number(url.searchParams.get('before')||0);
  if(path==='/api/chat'&&(!validCursor(after)||!validCursor(before)||(after&&before)))return reply({error:'Invalid conversation page.'},400);
  return useDatabase(env,async db=>{
    await setup(db);
    if(path==='/api/social'){
      const friends=await socialFriends(db,user.playerId);
      return reply({me:{playerId:user.playerId,username:user.username},canChat:acceptedPolicy(user),friends});
    }
    const pair=friendPair(user.playerId,other);
    if(path==='/api/chat'){
      const reason=await allowed(db,user.playerId,other);if(reason)return reply({error:reason},403);
      const filter={pair,...(after?{sequence:{$gt:after}}:before?{sequence:{$lt:before}}:{})};
      const rows=await db.collection('chatMessages').find(filter).sort({sequence:after?1:-1}).limit(51).toArray();
      const page=rows.slice(0,50);if(!after)page.reverse();
      return reply({messages:page.map(messageView),hasMore:rows.length>50});
    }
    const session=db.client.startSession();let result;
    try{await session.withTransaction(async()=>{
      const fresh=await db.collection('users').findOne({_id:user._id},{session});
      if(!fresh||activeBan(fresh)||!acceptedPolicy(fresh)){result=reply({error:'Chat is unavailable for this account.'},403);return;}
      if(path==='/api/chat/block'){
        const relationship=await db.collection('friendships').findOne({_id:pair,status:'accepted',members:user.playerId},{session});
        if(!relationship){result=reply({error:'Choose an accepted friend.'},403);return;}
        await db.collection('friendships').updateOne({_id:pair},{$inc:{chatRevision:1}},{session});
        const _id=user.playerId+':'+other;
        if(input.blocked)await db.collection('chatBlocks').updateOne({_id},{$set:{pair,blocker:user.playerId,members:[user.playerId,other]}},{upsert:true,session});
        else await db.collection('chatBlocks').deleteOne({_id},{session});
        result=reply({blocked:input.blocked});return;
      }
      const reason=await allowed(db,user.playerId,other,session);if(reason){result=reply({error:reason},403);return;}
      if(path==='/api/chat/read'){
        const thread=await db.collection('chatThreads').findOne({_id:pair},{session});
        if(input.sequence>(thread?.sequence||0)){result=reply({error:'Unknown message.'},400);return;}
        const seen=Math.max(input.sequence,thread?.seen?.[String(user.playerId)]||0);
        const unreadCount=await db.collection('chatMessages').countDocuments({pair,recipientId:user.playerId,sequence:{$gt:seen}},{session});
        if(thread)await db.collection('chatThreads').updateOne({_id:pair},{$set:{['seen.'+user.playerId]:seen,['unread.'+user.playerId]:unreadCount}},{session});
        result=reply({read:true,unreadCount});return;
      }
      const previous=await db.collection('chatMessages').findOne({senderId:user.playerId,clientId:input.clientId},{session});
      if(previous){result=previous.pair===pair?reply({message:messageView(previous)}):reply({error:'Start a new message.'},409);return;}
      const text=filteredForumText(input.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').trim());
      if(!text){result=reply({error:'Enter a message.'},400);return;}
      const now=Date.now(),window=Math.floor(now/60000)*60000;
      const rate=await db.collection('chatAttempts').findOneAndUpdate({_id:user.playerId+':'+window},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(window+120000)}},{upsert:true,returnDocument:'after',session});
      if(rate.count>20){result=reply({error:'Please slow down. Try again in a minute.'},429);return;}
      // Touch the shared friendship inside the transaction to serialize sends
      // against removing a friend or blocking a conversation.
      const touched=await db.collection('friendships').updateOne({_id:pair,status:'accepted'},{$inc:{chatRevision:1}},{session});
      if(!touched.matchedCount){result=reply({error:'This friendship changed. Refresh your friends.'},409);return;}
      const thread=await db.collection('chatThreads').findOneAndUpdate({_id:pair},{$inc:{sequence:1},$setOnInsert:{members:[user.playerId,other]}},{upsert:true,returnDocument:'after',session});
      const message={_id:pair+':'+thread.sequence,pair,sequence:thread.sequence,senderId:user.playerId,recipientId:other,clientId:input.clientId,text,createdAt:new Date(now)};
      await db.collection('chatMessages').insertOne(message,{session});
      await db.collection('chatThreads').updateOne({_id:pair},{$set:{lastMessage:{sequence:message.sequence,senderId:user.playerId,createdAt:message.createdAt}},$inc:{['unread.'+other]:1}},{session});
      result=reply({message:messageView(message)},201);
    });}finally{await session.endSession();}
    return result;
  });
}
