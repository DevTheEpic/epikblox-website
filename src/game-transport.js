// Only forwards to the configured game server. Tickets and bans are still checked there.
export async function handleGameTransport(request,env){
 const origin=new URL(request.url).origin;
 if(request.method!=='POST'||request.headers.get('Origin')!==origin||request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return new Response('Forbidden',{status:403});
 const reader=request.body?.getReader();if(!reader)return new Response('Missing request',{status:400});
 const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32768){await reader.cancel();return new Response('Request too large',{status:413});}chunks.push(value);}
 const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
 const url=new URL(env.MULTIPLAYER_URL);if(url.protocol!=='wss:')return new Response('Game server unavailable',{status:503});
 url.protocol='https:';url.pathname='/api/game-transport';url.search='';url.hash='';
 const headers={'Content-Type':'application/json',Origin:origin};const authorization=request.headers.get('Authorization');
 if(authorization){if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))return new Response('Invalid connection',{status:401});headers.Authorization=authorization;}
 const response=await fetch(url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(12000)});
 return new Response(response.body,{status:response.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
