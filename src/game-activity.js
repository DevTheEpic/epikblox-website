export async function handleGameActivity(request,env,fetchActivity=fetch) {
  const headers={'Cache-Control':'no-store, no-transform','Content-Type':'text/event-stream; charset=utf-8','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no'};
  if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
  const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),15000);
  const abort=()=>controller.abort();request.signal.addEventListener('abort',abort,{once:true});
  try{
    const url=new URL(env.MULTIPLAYER_URL);if(url.protocol!=='wss:')throw new Error('Invalid server');
    url.protocol='https:';url.pathname='/activity';url.search='';url.hash='';
    const upstream=await fetchActivity(url,{headers:{Accept:'text/event-stream'},redirect:'manual',signal:controller.signal});
    if(!upstream.ok||!upstream.headers.get('Content-Type')?.startsWith('text/event-stream')){controller.abort();throw new Error('Activity unavailable');}
    return new Response(upstream.body,{headers});
  }catch{
    controller.abort();return Response.json({error:'Player counts are temporarily unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}});
  }finally{clearTimeout(deadline);request.signal.removeEventListener('abort',abort);}
}
