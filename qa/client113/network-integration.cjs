// Run with Electron 44.7.0; network-only integration, no browser window/player.
const {app,session,net}=require('electron');
const http=require('node:http'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const {createRedirectFetch}=require('../../desktop/redirect-fetch.cjs');
const {createRouter,SITE}=require('../../desktop/routing.cjs');
const {createDesktopNetwork}=require('../../desktop/network.cjs');
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 let posts=0;
 const server=http.createServer((req,res)=>{
  if(/^\/redirect\//.test(req.url)){res.writeHead(Number(req.url.split('/').at(-1)),{Location:'/ok','Set-Cookie':'probe=yes; Path=/; HttpOnly'});res.end();}
  else if(req.url==='/gzip'){const b=zlib.gzipSync('compressed OK');res.writeHead(200,{'Content-Encoding':'gzip','Content-Length':b.length});res.end(b);}
  else if(req.url==='/empty'){res.writeHead(204);res.end();}
  else if(req.url==='/api/me'){res.setHeader('Content-Type','application/json');res.end('{"loggedIn":true}');}
  else if(req.url.startsWith('/games/')){res.writeHead(302,{Location:SITE+'/new'+req.url});res.end();}
  else if(req.url.startsWith('/new/games/')){res.end('<a href="/play/community/7/test">Play</a>');}
  else if(req.method==='POST'){posts++;const b=[];req.on('data',c=>b.push(c));req.on('end',()=>res.end(Buffer.concat(b)));}
  else res.end(req.headers.cookie||'OK');
 }).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const url='http://127.0.0.1:'+server.address().port,ses=session.fromPartition('network113-test');
 const send=createRedirectFetch(ses,o=>net.request(o));
 try{
  await assert.rejects(ses.fetch(url+'/redirect/302',{redirect:'manual'}),/Redirect was cancelled/);
  console.log('PASS reproduced original Electron manual-redirect failure');
  for(const status of [301,302,303,307,308]){const r=await send(new Request(url+'/redirect/'+status));assert.equal(r.status,status);assert.equal(r.headers.get('Location'),url+'/ok');}
  console.log('PASS all navigation redirect statuses returned intact');
  let r=await send(new Request(url+'/ok'));assert.match(await r.text(),/probe=yes/);console.log('PASS redirect session cookie retained');
  r=await send(new Request(url+'/gzip'));assert.equal(await r.text(),'compressed OK');assert.equal(r.headers.get('Content-Encoding'),null);console.log('PASS decoded response');
  r=await send(new Request(url+'/post',{method:'POST',body:'hello world'}));assert.equal(await r.text(),'hello world');assert.equal(posts,1);console.log('PASS POST body sent once');
  r=await send(new Request(url+'/empty'));assert.equal(r.status,204);assert.equal(await r.text(),'');
  r=await send(new Request(url+'/ok',{method:'HEAD'}));assert.equal(await r.text(),'');console.log('PASS empty and HEAD responses');
  await assert.rejects(send(new Request(url+'/ok',{signal:AbortSignal.abort()})));console.log('PASS cancelled request');
  const network=createDesktopNetwork(ses,{manualFetch:createRedirectFetch(ses,o=>net.request({...o,url:url+new URL(o.url).pathname}))});
  ses.protocol.handle('https',createRouter({engineRoot:__dirname,manifest:{files:{}},gameHTML:'<body data-game="crossroads">INSTALLED GAME</body>',remoteFetch:network,authenticateGame:async()=>{const r=await network(new Request(SITE+'/api/me'));return(await r.json()).loggedIn;}}));
  r=await ses.fetch(SITE+'/games/7/test');assert.equal(r.status,200);assert.match(await r.text(),/\/play\/community\/7\/test/);console.log('PASS Chromium follows community card redirect through installed router');
  for(const id of [1,7,1234567])for(const prefix of ['','/new']){r=await ses.fetch(SITE+prefix+'/play/community/'+id+'/test');assert.equal(r.status,200);assert.match(await r.text(),new RegExp('data-community="'+id+'"'));}
  console.log('PASS community launch routes use their own IDs, without Featured restriction');
  ses.protocol.unhandle('https');
 }catch(e){console.error(e);process.exitCode=1;}finally{server.close();app.exit(process.exitCode||0);}
});
