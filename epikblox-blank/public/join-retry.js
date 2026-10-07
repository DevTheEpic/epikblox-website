export function createJoinRetry({maxAttempts=5,stableMs=30000,now=()=>performance.now()}={}){
 let attempts=0,joinedAt=null;
 return {welcome(){joinedAt=now();},next(){
  if(joinedAt!==null&&now()-joinedAt>=stableMs)attempts=0;
  joinedAt=null;
  if(attempts>=maxAttempts)return null;
  return Math.min(15000,1000*2**attempts++);
 },get attempts(){return attempts;}};
}
export const shouldFallbackToHTTP=event=>[0,1005,1006,4005].includes(event.code);
