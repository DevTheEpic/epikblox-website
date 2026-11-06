const {SITE}=require('./routing.cjs');
const GAME_SERVER=SITE;
const originOf=value=>{try{return new URL(value).origin;}catch{return '';}};
// Keep the original renderer origin: protocol requests can omit the HTTP Origin
// header even though Electron supplies a verified initiatorOrigin separately.
function isSiteRequest(request){
 const origin=request.headers.get('Origin');
 if(origin && origin!==SITE)return false;
 if(request.initiatorOrigin && request.initiatorOrigin!==SITE)return false;
 return origin===SITE || request.initiatorOrigin===SITE || originOf(request.referrer)===SITE;
}
function createDesktopNetwork(ses,{manualFetch=(request,options)=>ses.fetch(request,options),onError=()=>{}}={}){
 const send=async request=>{
  const url=new URL(request.url),write=!['GET','HEAD','OPTIONS'].includes(request.method);
  if(url.origin!==SITE)return manualFetch(request,{bypassCustomProtocolHandlers:true,credentials:'omit',redirect:'manual'});
  const trusted=isSiteRequest(request);
  if(url.pathname==='/api/game-transport'&&request.method==='POST'){
   if(!trusted)return Response.json({error:'Invalid game request origin.'},{status:403});
   // The account origin routes to the directly deployed backend. No GitHub or
   // Render hostname is embedded in the installed client.
   const reader=request.body?.getReader();if(!reader)return Response.json({error:'Missing game request.'},{status:400});
   const chunks=[];let length=0;
   for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>32768){await reader.cancel();return Response.json({error:'Game request too large.'},{status:413});}chunks.push(value);}
   const body=new Uint8Array(length);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
   const headers=new Headers({'Content-Type':'application/json',Accept:'application/json',Origin:SITE});
   const auth=request.headers.get('Authorization');if(auth)headers.set('Authorization',auth);
   return ses.fetch(GAME_SERVER+'/api/game-transport',{method:'POST',headers,body,signal:request.signal,bypassCustomProtocolHandlers:true,credentials:'omit',redirect:'error'});
  }
  if(write&&trusted&&!request.headers.get('Origin')){
   const headers=new Headers(request.headers);headers.set('Origin',SITE);
   request=new Request(request,{headers});
  }
  return manualFetch(request,{bypassCustomProtocolHandlers:true,credentials:'include',redirect:'manual'});
 };
 return async request=>{try{return await send(request);}catch(error){if(!request.signal.aborted)onError({method:request.method,path:new URL(request.url).pathname,code:error.code||error.name});throw error;}};
}
module.exports={createDesktopNetwork,isSiteRequest,GAME_SERVER};
