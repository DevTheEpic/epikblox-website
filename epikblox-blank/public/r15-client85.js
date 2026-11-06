// The server resolves Bustus's rig. The room's signed names identify its wearer,
// including on older room servers which don't relay the new ticket field yet.
export async function loadR15Template(load,{fetcher=fetch}={}){
 try{
  const response=await fetcher('/api/avatar-profile?user=Bustus',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)return null;
  const {profile}=await response.json();
  if(profile?.playerId!==4||profile.bodyType!=='R15'||String(profile.username).toLowerCase()!=='bustus')return null;
  return await load();
 }catch(error){console.warn('R15 avatar could not load:',error.message);return null;}
}
