// Network/proxy buffers can deliver several seconds of valid messages together.
// Preserve a sustained limit without treating one catch-up burst as flooding.
export function createTrafficLimit({now=Date.now}={}){
  let at=now(),messages=180,bytes=192*1024;
  return {
    allow(size,time=now()){
      if(!Number.isSafeInteger(size)||size<0||size>4096)return false;
      const elapsed=Math.max(0,time-at)/1000;at=Math.max(at,time);
      messages=Math.min(180,messages+elapsed*60);
      bytes=Math.min(192*1024,bytes+elapsed*64*1024);
      if(messages<1||bytes<size)return false;
      messages--;bytes-=size;return true;
    }
  };
}
