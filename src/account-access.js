import {activeBan,isOwner} from './moderation.js';
import {networkKey,rememberNetwork,setNetworkBan,findNetworkBan} from './network-bans.js';

export async function applyAccountNetwork(request,env,db,user){
  if(!user)return null;
  const key=await networkKey(request,env);
  if(key&&(!user.networkKeys?.includes(key)||activeBan(user))){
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
