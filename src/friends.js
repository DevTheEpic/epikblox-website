import {ensurePlayerIds,publicMemberFilter,publicProjection,publicPlayer} from './players.js';
import {inputOf} from './account-email.js';
import {ensureDatabaseSetup} from './database-setup.js';
const reply=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const pair=(a,b)=>[a,b].sort((x,y)=>x-y).join(':');
const validId=n=>Number.isSafeInteger(n)&&n>0;
function relationship(record,id){return !record?'none':record.status==='accepted'?'friends':record.sender===id?'outgoing':'incoming';}
export async function handleFriends(request,env,getUser,useDatabase){
  if(!['GET','POST'].includes(request.method))return reply({error:'Use GET or POST.'},405);
  if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
  const user=await getUser(request,env);if(!user)return reply({error:'Log in to use friends.'},401);
  let input;
  if(request.method==='POST'){
    if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
    try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
    if(!validId(input.playerId)||!['request','accept','decline','cancel','remove'].includes(input.action))return reply({error:'Choose a valid player and action.'},400);
  }
  return useDatabase(env,async db=>{
    if(!user.playerId){await ensurePlayerIds(db);user.playerId=(await db.collection('users').findOne({_id:user._id},{projection:{playerId:1}}))?.playerId;}
    if(!validId(user.playerId))return reply({error:'Your player number could not load.'},503);
    const friends=db.collection('friendships'),url=new URL(request.url);
    await ensureDatabaseSetup(db,'friend-indexes-v1',()=>Promise.all([friends.createIndex({members:1,_id:1},{name:'friend_list'}),db.collection('friendAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_friend_attempts'})]));
    if(request.method==='GET'){
      if(url.searchParams.has('playerId')){
        const target=Number(url.searchParams.get('playerId'));if(!validId(target))return reply({error:'Invalid player.'},400);
        const record=await friends.findOne({_id:pair(user.playerId,target)});
        return reply({self:target===user.playerId,relationship:relationship(record,user.playerId),requestId:record?.requestId||null});
      }
      const after=url.searchParams.get('after')||'';if(after&&!/^\d{1,15}:\d{1,15}$/.test(after))return reply({error:'Invalid page.'},400);
      const limit=url.searchParams.has('limit')?Number(url.searchParams.get('limit')):200;
      if(!Number.isInteger(limit)||limit<1||limit>200)return reply({error:'Invalid page size.'},400);
      const status=url.searchParams.get('status');if(status&&status!=='accepted')return reply({error:'Invalid relationship filter.'},400);
      const records=await friends.find({members:user.playerId,...(status?{status}:{}),...(after?{_id:{$gt:after}}:{})}).sort({_id:1}).limit(limit+1).toArray();
      const page=records.slice(0,limit),ids=page.map(row=>row.members.find(id=>id!==user.playerId));
      const people=ids.length?await db.collection('users').find({...publicMemberFilter(),playerId:{$in:ids}},{projection:publicProjection}).toArray():[];
      const byId=new Map(people.map(person=>[person.playerId,publicPlayer(person)]));
      const items=page.map(row=>({player:byId.get(row.members.find(id=>id!==user.playerId)),relationship:relationship(row,user.playerId),requestId:row.requestId})).filter(row=>row.player);
      return reply({items,nextCursor:records.length>limit?page.at(-1)._id:null});
    }
    if(input.playerId===user.playerId)return reply({error:'You cannot add yourself.'},400);
    const key=pair(user.playerId,input.playerId);
    if(input.action==='request'){
      const target=await db.collection('users').findOne({...publicMemberFilter(),playerId:input.playerId},{projection:{_id:1}});if(!target)return reply({error:'Player not found.'},404);
      const existing=await friends.findOne({_id:key});if(existing)return reply({relationship:relationship(existing,user.playerId),requestId:existing.requestId});
      const now=Date.now(),start=Math.floor(now/3600000)*3600000;
      for(const [bucket,limit] of [['sender:'+user.playerId,40],['pair:'+key,4]]){
        const attempts=db.collection('friendAttempts'),_id=bucket+':'+start;
        try{await attempts.updateOne({_id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(start+7200000)}},{upsert:true});}catch(error){if(error.code!==11000)throw error;await attempts.updateOne({_id},{$inc:{count:1}});}
        if((await attempts.findOne({_id})).count>limit)return reply({error:'Too many friend requests. Please try again later.'},429,{'Retry-After':String(Math.ceil((start+3600000-now)/1000))});
      }
      const record={_id:key,members:[user.playerId,input.playerId],sender:user.playerId,recipient:input.playerId,status:'pending',requestId:crypto.randomUUID(),createdAt:new Date()};
      try{await friends.insertOne(record);}catch(error){if(error.code!==11000)throw error;}
      const current=await friends.findOne({_id:key});return reply({relationship:relationship(current,user.playerId),requestId:current.requestId});
    }
    let filter={_id:key,status:input.action==='remove'?'accepted':'pending'};
    if(input.action!=='remove'){
      if(typeof input.requestId!=='string'||input.requestId.length>64)return reply({error:'Reload the current friend request.'},400);
      filter={...filter,requestId:input.requestId,...(['accept','decline'].includes(input.action)?{recipient:user.playerId}:{sender:user.playerId})};
    }
    const result=input.action==='accept'?await friends.updateOne(filter,{$set:{status:'accepted',updatedAt:new Date()}}):await friends.deleteOne(filter);
    if(!(result.matchedCount||result.deletedCount))return reply({error:'This friendship or request changed. Please refresh.'},409);
    return reply({relationship:input.action==='accept'?'friends':'none'});
  });
}
