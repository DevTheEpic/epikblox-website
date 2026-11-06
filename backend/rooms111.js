import {DurableObject} from 'cloudflare:workers';
import R from './rapier111.mjs';
import {createRoomService111} from '../multiplayer-server/service111.js';
import {dispatchNode111} from './http-adapter111.js';
import {RoomSocket111} from './socket-adapter111.js';
let initialization;
export class EpikRooms111 extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.service=null;this.idleTimer=null;this.lastRequest=Date.now();}
 async getService(){
  if(!this.service)this.service=(async()=>{
   initialization??=R.init();await initialization;
   const service=await createRoomService111({secret:this.env.MULTIPLAYER_SECRET,origin:'https://epikblox-website.justusguy421.workers.dev',R,
    loadMap:async id=>{const path=id==='crossroads'?'/map.json':'/maps/'+id+'.json';const response=await this.env.ASSETS.fetch(new Request('https://assets.invalid'+path));if(!response.ok)throw Error('Map unavailable');return response.json();}
   });
   this.idleTimer=setInterval(()=>{if(!service.players.size&&!service.socketCount&&Date.now()-this.lastRequest>300000){clearInterval(this.idleTimer);this.idleTimer=null;this.service=null;this.ctx.waitUntil(service.dispose());}},15000);
   return service;
  })().catch(error=>{this.service=null;throw error;});
  return this.service;
 }
 async fetch(request){
  const url=new URL(request.url);this.lastRequest=Date.now();
  if(typeof this.env.MULTIPLAYER_SECRET!=='string'||this.env.MULTIPLAYER_SECRET.length<32)return Response.json({error:'Game service is not configured.'},{status:503});
  if(url.pathname==='/socket'){
   if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket required',{status:426});
   if(request.headers.get('Origin')!=='https://epikblox-website.justusguy421.workers.dev')return new Response('Forbidden',{status:403});
   const service=await this.getService(),pair=new WebSocketPair(),[client,server]=Object.values(pair);
   server.accept();service.connect(new RoomSocket111(server),request.headers.get('CF-Connecting-IP')||'unknown');
   return new Response(null,{status:101,webSocket:client});
  }
  if(!['/api/game-transport','/activity','/servers','/health','/internal/moderation'].includes(url.pathname))return new Response('Not found',{status:404});
  const service=await this.getService();
  return dispatchNode111(service.handle,request,url.pathname+url.search);
 }
}
export function gameService111(env){return env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName('epikblox-rooms111'));}
