import http from 'node:http';
import net from 'node:net';
import assert from 'node:assert/strict';
import {once}from'node:events';
import {spawn}from'node:child_process';
import {randomBytes}from'node:crypto';
import {fileURLToPath}from'node:url';
import {handleMultiplayerTicket}from'../src/multiplayer.js';
import {retiredClient117}from'../src/client-release117.js';
import {verifyModerationRequest}from'../multiplayer-server/moderation-auth.js';
import {handleBuild}from'../src/build.js';
import {memoryDB}from'../tests/helpers/memory-db.js';
const scenario=process.argv.find(v=>v.startsWith('--scenario='))?.slice(11);
if(!scenario){
 for(const mode of ['websocket','https']){
  const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--scenario='+mode],{stdio:'inherit',env:process.env});
  const [code]=await once(child,'exit');assert.equal(code,0,'Direct '+mode+' multiplayer check failed');
 }
 process.exit(0);
}
assert(['websocket','https'].includes(scenario));
const traffic={webSocket:0,directHttp:0,cloudflareRelay:0};
let gateway;
const privateId='12345678-1234-4234-9234-123456789012';
const storage=memoryDB({counters:[{_id:'build-collaboration-indexes-v2',ready:true}],privateBuildGames:[{_id:'901:'+privateId,id:privateId,name:'Native shared map',owner:901,creator:'NativeFixtureOne',collaborators:[902],revision:1,world:{version:1,spawn:[0,.04,0],parts:[{id:'baseplate',name:'Baseplate',p:[0,-.5,0],s:[128,1,128],q:[0,0,0,1],shape:1,color:'#73777c',surface:'studs',locked:true}]}}]});
const db={...storage,collection(name){const collection=storage.collection(name);return {...collection,async findOne(query,options){if(options?.projection?.world===0){const row=await collection.findOne(query);if(row)delete row.world;return row;}return collection.findOne(query,options);},find(query,options){if(options?.projection?.world!==0)return collection.find(query,options);const cursor=collection.find(query);const wrapped={sort(value){cursor.sort(value);return wrapped;},limit(value){cursor.limit(value);return wrapped;},async toArray(){return(await cursor.toArray()).map(row=>{delete row.world;return row;});}};return wrapped;}};}};
const useDatabase=(_env,callback)=>callback(db);
const secret=randomBytes(40).toString('hex'),users=new Map();let backend;
const accounts=http.createServer(async(req,res)=>{try{let body='';for await(const part of req){body+=part;if(body.length>65536)throw Error('Request too large');}let result;
 if(req.url==='/login'&&req.method==='POST'){const form=new URLSearchParams(body),name=form.get('identifier');if(!['NativeFixtureOne','NativeFixtureTwo'].includes(name)||form.get('password')!=='fixture-only')throw Error('Invalid fixture login');users.set(name,{_id:name,username:name,playerId:name.endsWith('One')?901:902,data:{},policyAcceptance:{version:'2026-10-12'}});res.writeHead(303,{'Set-Cookie':`fixture=${name}; HttpOnly; Path=/`,Location:'/home'});res.end();return;}
 const user=users.get(req.headers.cookie?.match(/(?:^|;\s*)fixture=([A-Za-z]+)/)?.[1]);
 if(req.url==='/api/me')result=Response.json(user?{loggedIn:true,username:user.username}:{loggedIn:false});
 else if(req.url==='/api/account/session/persist'&&req.method==='POST')result=Response.json(user?{saved:true}:{error:'Log in.'},{status:user?200:401});
 else if(req.url.startsWith('/api/multiplayer-ticket')){const request=new Request(origin+req.url,{method:req.method,headers:req.headers});result=retiredClient117(request,{enabled:true})||await handleMultiplayerTicket(request,{MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},async()=>user,useDatabase);if(result.ok){const value=await result.json();result=Response.json({...value,server:gatewayURL()});}}
 else if(req.url.startsWith('/api/build/'))result=await handleBuild(new Request(origin+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body}:{})}),{MULTIPLAYER_SECRET:secret},async()=>user,useDatabase);
 else if(req.url==='/api/game-transport'){traffic.cloudflareRelay++;result=Response.json({error:'The gameplay relay is disabled in this check.'},{status:503});}
 else if(req.url==='/api/internal/moderation'){if(!await verifyModerationRequest(secret,body,new Headers(req.headers),'status')){result=Response.json({error:'Forbidden'}, {status:403});}else{result=Response.json({accounts:JSON.parse(body).ids.map(id=>({id,banned:false,version:0}))});}}
 else result=Response.json({error:'Not found'},{status:404});
 res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});accounts.listen(0,'127.0.0.1');await once(accounts,'listening');const origin='http://127.0.0.1:'+accounts.address().port;
const reserve=http.createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));backend='http://127.0.0.1:'+port;
// Observe the real game protocol through a local TCP gateway. Its only HTTP
// compatibility mode rejects upgrades, forcing the direct HTTPS fallback.
function gatewayURL(){return 'ws://127.0.0.1:'+gateway.address().port+'/';}
gateway=http.createServer(async(req,res)=>{
 try{
  assert.equal(req.headers.cookie,undefined,'Website cookies leaked to the game server');
  assert.equal(req.headers.origin,origin);
  assert.equal(req.url,'/api/game-transport');traffic.directHttp++;
  let body='';for await(const chunk of req)body+=chunk;
  const headers={'Content-Type':'application/json',Origin:origin};
  if(req.headers.authorization)headers.Authorization=req.headers.authorization;
  const response=await fetch(backend+'/api/game-transport',{method:'POST',headers,body});
  // A game server's cookies must not overwrite the website sign-in jar.
  res.writeHead(response.status,{'Content-Type':'application/json','Set-Cookie':'fixture=game-server-cookie; HttpOnly; Path=/'});res.end(await response.text());
 }catch(error){res.writeHead(500);res.end(JSON.stringify({error:error.message}));throw error;}
});
gateway.on('upgrade',(req,socket,head)=>{
 assert.equal(req.headers.cookie,undefined,'Website cookies leaked to the WebSocket handshake');
 assert.equal(req.headers.origin,origin);
 if(scenario==='https'){socket.end('HTTP/1.1 426 Upgrade Required\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');return;}
 traffic.webSocket++;
 const upstream=net.connect(port,'127.0.0.1',()=>{
  const headers=[];for(let i=0;i<req.rawHeaders.length;i+=2)headers.push(req.rawHeaders[i]+': '+req.rawHeaders[i+1]);
  upstream.write(req.method+' '+req.url+' HTTP/1.1\r\n'+headers.join('\r\n')+'\r\n\r\n');if(head.length)upstream.write(head);
  socket.pipe(upstream);upstream.pipe(socket);
 });
 upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());
});
gateway.listen(0,'127.0.0.1');await once(gateway,'listening');
const game=spawn(process.execPath,['server.js'],{cwd:fileURLToPath(new URL('../multiplayer-server/',import.meta.url)),env:{...process.env,PORT:String(port),MULTIPLAYER_SECRET:secret,WEBSITE_ORIGIN:origin+'/',PUBLIC_ORIGIN:'https://epikblox-website.onrender.com',MONGODB_URI:''},stdio:['ignore','pipe','pipe']});let logs='';game.stdout.on('data',c=>logs+=c);game.stderr.on('data',c=>logs+=c);
try{await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Game server startup timed out: '+logs)),15000);const check=setInterval(()=>{if(logs.includes('is ready')){clearTimeout(timeout);clearInterval(check);resolve();}},50);game.once('exit',code=>{clearInterval(check);clearTimeout(timeout);reject(Error('Game server exited '+code+': '+logs));});});const cargo=spawn(process.env.CARGO||'cargo',['run','--release','--locked','--manifest-path',fileURLToPath(new URL('Cargo.toml',import.meta.url)),'--no-default-features','--example','protocol_check','--',origin],{stdio:'inherit'});const [code]=await once(cargo,'exit');if(code!==0)throw Error('Native protocol checks failed: '+code);assert.equal(traffic.cloudflareRelay,0,'Gameplay reached the Cloudflare relay');if(scenario==='websocket'){assert(traffic.webSocket>=4);assert.equal(traffic.directHttp,0);}else{assert.equal(traffic.webSocket,0);assert(traffic.directHttp>20);}console.log(JSON.stringify({scenario,...traffic,cookiesShared:false}));}finally{game.kill();gateway.closeAllConnections();gateway.close();accounts.closeAllConnections();await new Promise(resolve=>accounts.close(resolve));}
