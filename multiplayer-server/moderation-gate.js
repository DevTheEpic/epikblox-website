import {signModerationRequest} from './moderation-auth.js';
export function createModerationGate({origin,secret,fetchStatus=fetch,players,onRemove,now=Date.now}) {
 let checking=false;
 const diagnostics={lastSuccess:0,lastFailure:null,requests:0};
 async function lookup(ids){
  const body=JSON.stringify({ids});diagnostics.requests++;
  try {
  const response=await fetchStatus(new URL('/api/internal/moderation',origin),{method:'POST',headers:await signModerationRequest(secret,body,'status'),body,redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error('HTTP '+response.status);
  const data=await response.json();if(!Array.isArray(data.accounts))throw new Error('Invalid moderation response');
  diagnostics.lastSuccess=now();diagnostics.lastFailure=null;
  return new Map(data.accounts.map(account=>[account.id,account]));
  }catch(error){diagnostics.lastFailure=/^HTTP [0-9]{3}$/.test(error.message)?error.message:error.name;throw error;}
 }
 return {
  diagnostics,
  async join(identity){const account=(await lookup([identity.id])).get(identity.id);if(!account||account.banned)return 'banned';return account.version===(identity.authVersion||0)?null:'revoked';},
  async refresh(){
   if(checking)return;const active=[...players.values()];if(!active.length)return;
   checking=true;
   try{
    const accounts=await lookup(active.map(player=>player.id));
    for(const player of active){if(players.get(player.id)!==player)continue;const account=accounts.get(player.id);if(!account||account.banned)onRemove(player,'banned');else if(account.version!==(player.authVersion||0))onRemove(player,'revoked');else player.moderationChecked=now();}
   }catch{for(const player of active)if(now()-(player.moderationChecked||0)>60000&&players.get(player.id)===player)onRemove(player,'unavailable');}
   finally{checking=false;}
  },
  invalidate(ids,banned=false){for(const id of ids){const player=players.get(id);if(player)onRemove(player,banned?'banned':'revoked');}}
 };
}
