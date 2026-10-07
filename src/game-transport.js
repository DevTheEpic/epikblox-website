// Only forwards to the configured game server. Tickets and bans are still checked there.
export async function handleGameTransport(request,env,fetchGame=fetch){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const origin=new URL(request.url).origin;
 if(request.method!=='POST'||request.headers.get('Origin')!==origin||request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Forbidden.'},403);
 const reader=request.body?.getReader();if(!reader)return reply({error:'Missing request.'},400);
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32768){await reader.cancel();return reply({error:'Request too large.'},413);}chunks.push(value);}}catch{return reply({error:'Could not read game request.'},400);}
 const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
 let url;try{url=new URL(env.MULTIPLAYER_URL);if(url.protocol!=='wss:'||url.username||url.password)throw Error();}catch{return reply({error:'The multiplayer server is not configured.',code:'GAME_SERVER_CONFIG'},503);}
 url.protocol='https:';url.pathname='/api/game-transport';url.search='';url.hash='';
 let requestData;try{requestData=JSON.parse(new TextDecoder().decode(body));}catch{return reply({error:'Invalid request.'},400);}
 if(!requestData||typeof requestData!=='object'||Array.isArray(requestData))return reply({error:'Invalid request.'},400);
 const session=requestData.session;
 if(session!==undefined&&(typeof session!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(session)))return reply({error:'Invalid connection.'},401);
 const headers={'Content-Type':'application/json',Accept:'application/json',Origin:origin};let authorization=request.headers.get('Authorization');
 if(session&&authorization&&authorization!=='Bearer '+session)return reply({error:'Invalid connection.'},401);
 if(!authorization&&session)authorization='Bearer '+session;
 if(authorization){if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))return reply({error:'Invalid connection.'},401);headers.Authorization=authorization;}
 let response;
 try{response=await fetchGame(url.href,{method:'POST',headers,body,redirect:'manual',signal:AbortSignal.timeout(12000)});}catch(error){
  console.error('Game relay failed:',error?.name||'Error');
  const timeout=['TimeoutError','AbortError'].includes(error?.name);
  return reply({error:timeout?'The game server took too long to respond. Please retry.':'Could not reach the Render game server. Please retry.',code:timeout?'GAME_SERVER_TIMEOUT':'GAME_SERVER_UNAVAILABLE'},503);
 }
 if(!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')||response.status<200||response.status>=300&&response.status<400){
  await response.body?.cancel();return reply({error:'The game server returned a page instead of game data. Please retry.',code:'GAME_SERVER_RESPONSE'},502);
 }
 let data;try{data=await response.json();}catch{return reply({error:'The game server returned invalid data. Please retry.',code:'GAME_SERVER_RESPONSE'},502);}
 if(!data||typeof data!=='object'||Array.isArray(data))return reply({error:'The game server returned invalid data. Please retry.',code:'GAME_SERVER_RESPONSE'},502);
 return reply(data,response.status);
}
