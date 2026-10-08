export function createJoinRetry({maxAttempts=5,stableMs=30000,now=()=>performance.now()}={}){
 let attempts=0,joinedAt=null;
 return {welcome(){joinedAt=now();},next(){
  if(joinedAt!==null&&now()-joinedAt>=stableMs)attempts=0;
  joinedAt=null;
  if(attempts>=maxAttempts)return null;
  return Math.min(15000,1000*2**attempts++);
 },get attempts(){return attempts;}};
}
export const shouldFallbackToHTTP=(event,{welcomed=false}={})=>[0,1005,1006,4005].includes(event.code)||!welcomed&&event.code===1000;

// Some proxy WebSockets never report a close after failing. Release the join
// independently, so the caller can obtain a fresh ticket for HTTPS.
export function watchDirectJoin(connection,onUnavailable,{timeoutMs=3000}={}){
 let done=false;
 const timer=setTimeout(fail,timeoutMs);
 function dispose(){done=true;clearTimeout(timer);}
 function fail(){
  if(done)return;
  dispose();onUnavailable();
  try{connection.close();}catch{}
 }
 return {fail,welcome:dispose,dispose};
}

const transportKey='epikblox-https-until';
export function prefersHTTPS(storage,now=Date.now()){
 try{return Number((storage||globalThis.sessionStorage)?.getItem(transportKey))>now;}catch{return false;}
}
export function rememberHTTPS(storage,now=Date.now()){
 try{(storage||globalThis.sessionStorage)?.setItem(transportKey,String(now+5*60*1000));}catch{}
}
