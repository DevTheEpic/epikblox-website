// Appearance packets arrive every frame. Only changed outfits load assets.
// Serialize loads so a slow previous outfit cannot overwrite a newer one.
export function createOutfitSync(apply,{retryDelays=[1000,3000,10000],onError=console.warn}={}) {
  let wanted=null,key=null,revision=0,processed=0,attempt=0,running=null,timer=null,disposed=false;
  async function run() {
    while(!disposed) {
      const version=revision,ids=wanted;
      let complete=false;
      let result;try{result=await apply(ids,{isCurrent:()=>!disposed&&version===revision});complete=result!==false&&result?.ok!==false;}catch(error){result={ok:false,status:'failed',error:error.message};onError(error);}
      if(disposed)return;
      if(version!==revision)continue;
      processed=version;
      if(!complete&&attempt<retryDelays.length) {
        timer=setTimeout(()=>{timer=null;start();},retryDelays[attempt++]);
      }
      return result;
    }
  }
  function start() {
    if(!running)running=run().finally(()=>{
      running=null;
      if(!disposed&&processed!==revision)start();
    });
    return running;
  }
  return {
    update(items) {
      if(disposed||!Array.isArray(items))return running;
      const ids=[...new Set(items.filter(id=>typeof id==='string'))].sort(),next=JSON.stringify(ids);
      if(next===key)return running;
      wanted=ids;key=next;revision++;attempt=0;
      clearTimeout(timer);timer=null;return start();
    },
    refresh(){if(disposed||!wanted)return running;revision++;attempt=0;clearTimeout(timer);timer=null;return start();},
    dispose(){disposed=true;clearTimeout(timer);timer=null;}
  };
}
