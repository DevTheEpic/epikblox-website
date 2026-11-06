export const FALLBACK_GAME_OWNER='Bustus';
export const FALLBACK_GAME_OWNER_ID=4;
export const fallbackGameOwner=()=>({creator:FALLBACK_GAME_OWNER,creatorId:FALLBACK_GAME_OWNER_ID});
export async function resolveGameOwner(game,initial=fallbackGameOwner(),fetcher=globalThis.fetch){
 try{
  const response=await fetcher('/api/games/owner?game='+encodeURIComponent(game),{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!response.ok)return initial;
  const data=await response.json();
  if(typeof data.creator!=='string'||!data.creator.trim())return initial;
  return {creator:data.creator,creatorId:Number.isSafeInteger(data.creatorId)&&data.creatorId>0?data.creatorId:null};
 }catch{return initial;}
}
export function showGameOwner(element,owner,{link=false}={}){
 if(!link||!owner.creatorId){element.textContent=owner.creator;return;}
 const a=element.ownerDocument.createElement('a');
 const prefix=element.ownerDocument.location?.pathname.startsWith('/new/')?'/new':'';
 a.href=prefix+'/users/'+owner.creatorId;a.textContent=owner.creator;element.replaceChildren(a);
}
