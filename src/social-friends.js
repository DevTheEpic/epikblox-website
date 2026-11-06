import {publicMemberFilter,publicProjection,publicPlayer} from './players.js';
import {presenceState} from './presence.js';
export const friendPair=(a,b)=>[a,b].sort((x,y)=>x-y).join(':');
export const presenceRank=state=>state==='playing'?0:state==='online'?1:2;
export function compareFriends(a,b){return presenceRank(a.state)-presenceRank(b.state)||a.player.username.localeCompare(b.player.username,'en',{sensitivity:'base'})||a.player.playerId-b.player.playerId;}
export async function socialFriends(db,playerId){
  const friendships=await db.collection('friendships').find({members:playerId,status:'accepted'}).limit(1000).toArray();
  const ids=[...new Set(friendships.flatMap(row=>row.members).filter(id=>id!==playerId))];
  if(!ids.length)return [];
  const now=new Date();
  const pairs=ids.map(id=>friendPair(playerId,id));
  const [people,presence,threads,blocks]=await Promise.all([
    db.collection('users').find({...publicMemberFilter(),playerId:{$in:ids}},{projection:publicProjection}).toArray(),
    db.collection('playerPresence').find({playerId:{$in:ids},expiresAt:{$gt:now}},{projection:{playerId:1,playing:1,expiresAt:1,gameURL:1}}).limit(4000).toArray(),
    db.collection('chatThreads').find({_id:{$in:pairs}},{projection:{members:1,lastMessage:1,seen:1,unread:1}}).toArray(),
    db.collection('chatBlocks').find({pair:{$in:pairs}}).toArray()
  ]);
  const byPresence=new Map(),byThread=new Map(threads.map(t=>[t._id,t]));
  for(const row of presence){if(!byPresence.has(row.playerId))byPresence.set(row.playerId,[]);byPresence.get(row.playerId).push(row);}
  return people.map(person=>{
    const active=byPresence.get(person.playerId)||[],state=presenceState(active,now.getTime());
    const pair=friendPair(playerId,person.playerId),thread=byThread.get(pair);
    const blocked=blocks.some(b=>b.pair===pair),blockedByMe=blocks.some(b=>b.pair===pair&&b.blocker===playerId);
    const gameURL=active.filter(p=>p.playing&&p.gameURL).sort((a,b)=>new Date(b.expiresAt)-new Date(a.expiresAt))[0]?.gameURL||null;
    const unreadCount=blocked?0:Math.max(0,thread?.unread?.[String(playerId)]||0);
    return {player:publicPlayer(person),state,gameURL,blocked,blockedByMe,unread:unreadCount>0,unreadCount};
  }).sort(compareFriends);
}
