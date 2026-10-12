// Shared in-flight requests; a failed asset never becomes a permanent cache hit.
const pending=new Map();
let active=0;
const waiting=[];
export class AssetError extends Error {
  constructor(message,status=0){super(message);this.status=status;this.transient=!status||status===408||status===429||status>=500;}
}
async function slot(work){
  if(active>=4){
    if(waiting.length>=64)throw new AssetError('Asset queue full',503);
    await new Promise((resolve,reject)=>{
      const entry={resolve:()=>{clearTimeout(timer);resolve();}};
      const timer=setTimeout(()=>{const index=waiting.indexOf(entry);if(index>=0)waiting.splice(index,1);reject(new AssetError('Asset queue timed out',503));},8000);
      waiting.push(entry);
    });
  }else active++;
  try{return await work();}finally{if(waiting.length)waiting.shift().resolve();else active--;}
}
export function assetBytes(url){
  if(!pending.has(url)){
    const task=slot(async()=>{
      for(let attempt=0;;attempt++){
        try{
          const response=await fetch(url,{signal:AbortSignal.timeout(8000)});
          if(!response.ok)throw new AssetError('Asset unavailable: '+url,response.status);
          if(response.headers.get('Content-Type')?.includes('text/html'))throw new AssetError('Unexpected asset response',502);
          return await response.arrayBuffer();
        }catch(error){
          const failure=error instanceof AssetError?error:new AssetError(error.message);
          if(!failure.transient||attempt>=1)throw failure;
          await new Promise(resolve=>setTimeout(resolve,250));
        }
      }
    }).finally(()=>pending.delete(url));
    pending.set(url,task);
  }
  return pending.get(url);
}
export async function assetImage(url){
  const blob=new Blob([await assetBytes(url)]),objectURL=URL.createObjectURL(blob);
  try{
    const image=new Image();image.src=objectURL;await bounded(image.decode(),8000);return image;
  }finally{URL.revokeObjectURL(objectURL);}
}
export function latestTask(prepare,commit,release=()=>{}){
  let generation=0,disposed=false,running=false,wanted=null;
  async function run(){
    running=true;
    while(wanted&&!disposed){
      const job=wanted;wanted=null;
      let value;
      try{
        value=await prepare(job.input,()=>!disposed&&job.id===generation);
        if(disposed||job.id!==generation){release(value);job.resolve({ok:false,status:'superseded'});}
        else{await commit(value);job.resolve(value?.result||{ok:true,status:'ready'});}
      }catch(error){release(value);job.resolve({ok:false,status:'failed',error:error.message});}
    }
    running=false;
  }
  return {
    update(input){
      if(disposed)return Promise.resolve({ok:false,status:'disposed'});
      wanted?.resolve({ok:false,status:'superseded'});
      const promise=new Promise(resolve=>{wanted={input,id:++generation,resolve};});
      if(!running)void run();
      return promise;
    },
    dispose(){disposed=true;generation++;wanted?.resolve({ok:false,status:'disposed'});wanted=null;}
  };
}

export async function bounded(promise,ms){
 let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new AssetError('Asset readiness timed out')),ms);})]);}finally{clearTimeout(timer);}
}
