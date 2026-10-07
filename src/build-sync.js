import {applyBuildChanges} from './build-operations.js';

export function createBuildSync({game,api,onState,onStatus,editing=()=>false,schedule=fn=>setTimeout(fn,1500),cancel=clearTimeout}){
  let snapshot=structuredClone(game),queue=[],sending=false,timer=null,disposed=false,lastError=null;
  const waiters=[];
  function settle(){if(queue.length||sending)return;for(const waiter of waiters.splice(0))lastError?waiter.reject(lastError):waiter.resolve(snapshot);}
  function repaint(){
    if(editing()||disposed)return;
    let world=snapshot.world;
    for(const item of queue){try{world=applyBuildChanges(world,item.edits);}catch{return;}}
    onState({...snapshot,world});
  }
  function receive(next){
    if(!next?.world||!Number.isSafeInteger(next.revision)||next.revision<snapshot.revision)return;
    snapshot={...snapshot,...structuredClone(next)};repaint();
  }
  async function pump(){
    if(disposed||sending||!queue.length)return;
    sending=true;const item=queue[0];onStatus('Saving shared changes…');
    try{
      const result=await api('/'+game.id+'/edits',{method:'POST',body:JSON.stringify(item)});
      queue.shift();lastError=null;receive(result);onStatus(queue.length?'Saving shared changes…':'All changes saved · Live editing');
    }catch(error){
      if(error.code==='BRICK_CONFLICT'||error.status===400||error.status===403||error.status===404){
        queue.shift();lastError=error;
        try{receive(await api('/'+game.id));}catch{}
        // Later changes may depend on the rejected brick. Keep independent changes.
        let world=snapshot.world;
        queue=queue.filter(item=>{try{world=applyBuildChanges(world,item.edits);return true;}catch{return false;}});
        repaint();onStatus(error.message,true);
      }else{
        lastError=error;onStatus('Changes waiting to save. Retrying…',true);
        timer=schedule(()=>{timer=null;pump();});
      }
    }finally{sending=false;settle();if(queue.length&&!timer&&!disposed)pump();}
  }
  return {
    get pending(){return queue.length>0||sending;},get revision(){return snapshot.revision;},
    submit(edits){if(disposed||!edits.length)return;lastError=null;queue.push({operationId:crypto.randomUUID(),edits:structuredClone(edits)});pump();},
    receive,resume:repaint,
    flush(){if(!queue.length&&!sending)return lastError?Promise.reject(lastError):Promise.resolve(snapshot);return new Promise((resolve,reject)=>{waiters.push({resolve,reject});pump();});},
    dispose(){disposed=true;if(timer)cancel(timer);for(const w of waiters.splice(0))w.reject(Error('Editor closed.'));}
  };
}
