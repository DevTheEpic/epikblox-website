import {FALLBACK_GAME_OWNER} from '../epikblox-blank/public/game-owner76.js';
export {FALLBACK_GAME_OWNER};
export async function gameOwners(db,games){
 const ids=[...new Set(games.map(g=>g.owner).filter(id=>Number.isSafeInteger(id)&&id>0))];
 const users=db.collection('users'),projection={username:1,playerId:1};
 const [owners,fallback]=await Promise.all([
  ids.length?users.find({playerId:{$in:ids}},{projection}).toArray():[],
  users.findOne({usernameKey:FALLBACK_GAME_OWNER.toLowerCase()},{projection})
 ]);
 const byId=new Map(owners.filter(u=>typeof u.username==='string'&&u.username.trim()).map(u=>[u.playerId,u]));
 return games.map(game=>{const user=byId.get(game.owner)||fallback;
  return {...game,creator:user?.username||FALLBACK_GAME_OWNER,owner:Number.isSafeInteger(user?.playerId)&&user.playerId>0?user.playerId:null};
 });
}
