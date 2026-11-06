export const SCREEN_EFFECTS93=Symbol('screenEffects93');
const encoder=new TextEncoder(),decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const key=secret=>crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function signSession(payload,secret){const body=encode(encoder.encode(JSON.stringify(payload))),signature=await crypto.subtle.sign('HMAC',await key(secret),encoder.encode(body));return body+'.'+encode(new Uint8Array(signature));}
export async function issueScreenSession93(ticket,secret){
 const now=Math.floor(Date.now()/1000);return signSession({aud:'epik-screen93',sub:ticket.sub,playerId:ticket.playerId,name:ticket.name,room:ticket.gameId+'|'+(ticket.serverId||'shared'),jti:crypto.randomUUID(),exp:now+21600},secret);
}
async function claimsOf(token,secret,now){
 if(typeof token!=='string'||token.length>2048)return null;
 try{const parts=token.split('.');if(parts.length!==2||!await crypto.subtle.verify('HMAC',await key(secret),decode(parts[1]),encoder.encode(parts[0])))return null;
  const c=JSON.parse(new TextDecoder().decode(decode(parts[0])));return c.aud==='epik-screen93'&&typeof c.name==='string'&&c.name.length<=40&&typeof c.sub==='string'&&c.exp>now/1000&&typeof c.room==='string'&&c.room.length<=256&&typeof c.jti==='string'&&Number.isSafeInteger(c.playerId)&&c.playerId>0?c:null;
 }catch{return null;}
}
export class ScreenEffectStore93{
 constructor(storage=null){this.storage=storage;this.sessions=new Map();this.effects=new Map();this.lastCommand=new Map();this.now=Date.now();this.ready=this.restore();}
 async restore(){const saved=await this.storage?.get('hell-world98');if(saved?.version===98){this.sessions=new Map(saved.sessions);this.effects=new Map(saved.effects);}}
 removeSession(id){this.sessions.delete(id);for(const [k,e]of this.effects){e.sessions=e.sessions.filter(s=>s!==id);if(!e.sessions.length)this.effects.delete(k);}}
 prune(now){this.now=now;const held=new Set([...this.effects.values()].flatMap(e=>e.sessions));for(const [id,s]of this.sessions)if(s.exp*1000<=now||s.until<=now&&!held.has(id))this.removeSession(id);for(const [id,time]of this.lastCommand)if(time<now-60000)this.lastCommand.delete(id);}
 members(room){const members=new Map(),held=new Set([...this.effects.values()].flatMap(e=>e.sessions));for(const [id,s]of this.sessions)if(s.room===room&&(s.until>this.now||held.has(id)))members.set(s.playerId,{playerId:s.playerId,name:s.name,ready:members.get(s.playerId)?.ready||s.clientRevision>=98});return [...members.values()];}
 async save(){if(!this.storage)return;const held=new Set([...this.effects.values()].flatMap(e=>e.sessions));await this.storage.put('hell-world98',{version:98,effects:[...this.effects],sessions:[...this.sessions].filter(([id])=>held.has(id))});}
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function inputOf(request){
 const reader=request.body?.getReader();if(!reader)throw Error();let bytes=0,text='';const decoder=new TextDecoder();
 for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel();throw Error();}text+=decoder.decode(value,{stream:true});}
 const input=JSON.parse(text+decoder.decode());if(!input||typeof input!=='object'||Array.isArray(input))throw Error();return input;
}
export async function handleScreenEffects93(request,env,getUser,{now=Date.now(),store=env[SCREEN_EFFECTS93]}={}){
 if(request.method!=='POST')return reply({error:'Use POST.'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
 if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'Expected JSON.'},415);
 const user=await getUser(request,env);if(!user?.playerId)return reply({error:'Log in first.'},401);
 let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid request.'},400);}
 const c=await claimsOf(input.session,env.MULTIPLAYER_SECRET,now);
 if(!c||c.sub!==String(user._id)||c.playerId!==user.playerId||c.name.toLowerCase()!==user.username.toLowerCase())return reply({error:'Rejoin the game to refresh this connection.'},401);
 if(!store)return reply({error:'Screen effects are temporarily unavailable.'},503);
 await store.ready;store.prune(now);const canControl=user.playerId===4&&user.username.toLowerCase()==='bustus',targetKey=id=>c.room+'|'+id;let renewedSession;
 if(input.action==='heartbeat'){
  if(store.sessions.size>=4096&&!store.sessions.has(c.jti))return reply({error:'Try again shortly.'},503);
  if(c.exp*1000-now<300000){c.exp=Math.floor(now/1000)+21600;renewedSession=await signSession(c,env.MULTIPLAYER_SECRET);}
  store.sessions.set(c.jti,{...c,clientRevision:Number(input.clientRevision)||0,until:now+10000});
  if(renewedSession)await store.save();
 }else if(input.action==='dismiss')return reply({error:'Only Bustus can bring players back. You can leave the game.'},403);
 else if(input.action==='leave'){store.removeSession(c.jti);await store.save();return reply({ok:true});}
 else if(input.action==='set'||input.action==='clear'){
  if(!canControl)return reply({error:'Only Bustus can use this control.'},403);
  if(!store.sessions.has(c.jti))return reply({error:'Join the game first.'},409);
  if(now-(store.lastCommand.get(c.sub)??-Infinity)<700)return reply({error:'Wait a moment before changing the effect again.'},429);
  if(input.action==='clear'){for(const [id,e]of store.effects)if(e.room===c.room)store.effects.delete(id);}
  else{
   if(!Number.isSafeInteger(input.targetId)||typeof input.enabled!=='boolean')return reply({error:'Choose a player.'},400);
   const target=store.members(c.room).find(p=>p.playerId===input.targetId);if(!target)return reply({error:'That player is no longer in your game.'},409);if(input.enabled&&!target.ready)return reply({error:'That player needs to rejoin to load Hell World.'},409);
   if(input.enabled){const sessions=[...store.sessions].filter(([,s])=>s.room===c.room&&s.playerId===input.targetId&&s.clientRevision>=98&&s.until>now).map(([id])=>id);if(!sessions.length)return reply({error:'That player is no longer in your game.'},409);store.effects.set(targetKey(input.targetId),{room:c.room,id:crypto.randomUUID(),startedAt:now,sessions});}else store.effects.delete(targetKey(input.targetId));
  }
  store.lastCommand.set(c.sub,now);await store.save();
 }else return reply({error:'Unknown action.'},400);
 const effect=store.effects.get(targetKey(c.playerId)),active=!!effect?.sessions.includes(c.jti);
 return reply({canControl,effect:'hell-maze94',active,effectId:active?effect.id:null,activeUntil:0,serverTime:now,...renewedSession?{renewedSession}:{},players:canControl?store.members(c.room).map(p=>({...p,active:!!store.effects.get(targetKey(p.playerId))})).sort((a,b)=>a.name.localeCompare(b.name)):[]});
}
