import {signModerationRequest} from './moderation-auth.js';
export function createModerationGate({origin,secret,fetchStatus=fetch,players,onRemove,now=Date.now}) {
 let checking=false;
 async function lookup(ids){
  const body=JSON.stringify({ids});
  const response=await fetchStatus(new URL('/api/internal/moderation',origin),{method:'POST',headers:await signModerationRequest(secret,body,'status'),body,redirect:'error',signal:AbortSignal.timeout(4000)});
  if(!response.ok)throw new Error('Moderation service unavailable');
  const data=await response.json();if(!Array.isArray(data.accounts))throw new Error('Invalid moderation response');
  return new Map(data.accounts.map(account=>[account.id,account]));
 }
 return {
  async join(identity){const account=(await lookup([identity.id])).get(identity.id);if(!account||account.banned)return 'banned';return account.version===(identity.authVersion||0)?null:'revoked';},
  async refresh(){
   if(checking)return;const active=[...players.values()];if(!active.length)return;
   checking=true;
   try{
    const accounts=await lookup(active.map(player=>player.id));
    for(const player of active){if(players.get(player.id)!==player)continue;const account=accounts.get(player.id);if(!account||account.banned)onRemove(player,'banned');else if(account.version!==(player.authVersion||0))onRemove(player,'revoked');else player.moderationChecked=now();}
   }catch{for(const player of active)if(now()-(player.moderationChecked||0)>12000&&players.get(player.id)===player)onRemove(player,'unavailable');}
   finally{checking=false;}
  },
  invalidate(ids,banned=false){for(const id of ids){const player=players.get(id);if(player)onRemove(player,banned?'banned':'revoked');}}
 };
}
