import {activeBan,isOwner} from './moderation.js';
import {networkKey,rememberNetwork,setNetworkBan,findNetworkBan} from './network-bans.js';

// Runtime reads can check policy without triggering account backfills or
// changing which networks are recorded on a real account.
export function readOnlyRuntimeRequest(request) {
  const url = new URL(request.url);
  if (/^\/api\/build\/(?:games\/[a-f0-9-]{36}\/preview|previews\/[a-f0-9-]{36}(?:\/stop)?|internal\/(?:publication|preview))$/.test(url.pathname)) return true;
  if (url.pathname === '/api/multiplayer-ticket') return /^preview:[a-f0-9-]{36}$/.test(url.searchParams.get('game') || '');
  if (url.pathname === '/api/internal/moderation') return true;
  return (request.method === 'GET' || request.method === 'HEAD') &&
    /^\/api\/(?:avatar-profile|avatar-image|faces\/[^/]+\/image|catalog\/creations\/[^/]+\/(?:image|model))$/.test(url.pathname);
}

export async function applyAccountNetwork(request,env,db,user){
  if(!user)return null;
  const key=await networkKey(request,env);
  // Play Test can check account and network bans without recording gameplay or
  // writing a newly encountered network to the player's live account.
  if(!readOnlyRuntimeRequest(request)&&key&&(!user.networkKeys?.includes(key)||activeBan(user))){
    const session=db.client.startSession();
    try{user=await session.withTransaction(async()=>{
      const current=await db.collection('users').findOne({_id:user._id},{session});
      if(!current)return null;
      const known=current.networkKeys?.includes(key);
      await rememberNetwork(db,current,key,{session});
      const ban=activeBan(current);
      // Serializes against moderator changes, preventing an unban from being undone.
      if(ban||!known)await db.collection('users').updateOne({_id:current._id},{$inc:{'moderation.revision':1}},{session});
      if(ban)await setNetworkBan(db,current,ban,{session});
      return current;
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});}finally{await session.endSession();}
  }
  if(user&&!isOwner(user))user.networkBan=await findNetworkBan(db,[...(user.networkKeys||[]),key]);
  return user;
}

