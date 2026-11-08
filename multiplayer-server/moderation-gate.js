import {signModerationRequest} from './moderation-auth.js';

export function createModerationGate({origin,secret,fetchStatus=fetch,players,onRemove,onPause=()=>{},now=Date.now}) {
  const accountId=player=>player.accountId??player.id;
  let checking=false;
  const diagnostics={lastSuccess:0,lastFailure:null,requests:0,failures:0,paused:0};
  async function lookup(ids){
    const body=JSON.stringify({ids});
    for(let attempt=0;attempt<2;attempt++){
      diagnostics.requests++;
      try{
        const response=await fetchStatus(new URL('/api/internal/moderation',origin),{
          method:'POST',headers:await signModerationRequest(secret,body,'status'),body,
          redirect:'manual',signal:AbortSignal.timeout(12000)
        });
        if(!response.ok){const error=new Error('HTTP '+response.status);error.retryable=response.status===429||response.status>=500;throw error;}
        const data=await response.json();
        if(!Array.isArray(data.accounts)||data.accounts.length!==ids.length)throw new Error('Invalid moderation response');
        const accounts=new Map();
        for(const account of data.accounts){
          if(!account||!ids.includes(account.id)||accounts.has(account.id)||typeof account.banned!=='boolean'||!Number.isSafeInteger(account.version)||account.version<0)throw new Error('Invalid moderation response');
          accounts.set(account.id,account);
        }
        diagnostics.lastSuccess=now();diagnostics.lastFailure=null;
        return accounts;
      }catch(error){
        diagnostics.failures++;
        diagnostics.lastFailure=/^HTTP [0-9]{3}$/.test(error.message)?error.message:error.name;
        if(attempt||!(error.retryable||['TimeoutError','AbortError','TypeError'].includes(error.name)))throw error;
      }
    }
  }
  function pause(player,value){
    if(Boolean(player.accountPaused)===value)return;
    player.accountPaused=value;onPause(player,value);
  }
  return {
    diagnostics,
    async join(identity){
      const id=accountId(identity);
      const account=(await lookup([id])).get(id);
      if(!account||account.banned)return 'banned';
      return account.version===(identity.authVersion||0)?null:'revoked';
    },
    async refresh(){
      if(checking)return;
      const active=[...players.values()];if(!active.length)return;
      checking=true;
      try{
        const batches=[];
        for(let i=0;i<active.length;i+=64)batches.push(active.slice(i,i+64));
        await Promise.all(batches.map(async batch=>{
          try{
            const accounts=await lookup([...new Set(batch.map(accountId))]);
            for(const player of batch){
              if(players.get(player.id)!==player)continue;
              const account=accounts.get(accountId(player));
              if(!account||account.banned)onRemove(player,'banned');
              else if(account.version!==(player.authVersion||0))onRemove(player,'revoked');
              else{player.moderationChecked=now();pause(player,false);}
            }
          }catch{
            for(const player of batch)if(players.get(player.id)===player&&now()-(player.moderationChecked||0)>60000)pause(player,true);
          }
        }));
      }finally{
        diagnostics.paused=[...players.values()].filter(p=>p.accountPaused).length;
        checking=false;
      }
    },
    invalidate(ids,banned=false){
      const invalid=new Set(ids);
      for(const player of players.values())if(invalid.has(accountId(player)))onRemove(player,banned?'banned':'revoked');
    }
  };
}
