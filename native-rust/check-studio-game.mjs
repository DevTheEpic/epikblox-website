import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {handleBuild} from '../src/build.js';
import {handleCommunityGames} from '../src/community-games.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {memoryDB} from '../tests/helpers/memory-db.js';

const root = fileURLToPath(new URL('../',import.meta.url));
const soak=process.argv[2]==='--avatar-soak';
const worldFile=soak && process.env.EPIK_SOAK_WORLD_FILE;
const worldBytes=await readFile(worldFile || new URL('../studio/templates/join-beacon.json',import.meta.url));
// Overrides must be a known archived scene or the bundled Terrain Test.
// The hash covers geometry, spawn and terrain only. Authoring data never enters the fixture.
const worldHash=createHash('sha256').update(worldBytes).digest('hex');
const buildTestHash='d782fc64db2a611c5f6a67a4718238912614b0cf21ffcae050d25a3b8799bf73';
const terrainTestHash='74f319adfc893642105c0651e414aefaf5be5842e2ec85b77070e481b9773515';
if(worldFile)assert([buildTestHash,terrainTestHash].includes(worldHash),'Unexpected map fixture');
const template=JSON.parse(worldBytes);
const lightingTest=process.env.EPIK_TEST_LIGHTS==='1';
const testVersion=lightingTest?'v4':'v2';
if(lightingTest){
    assert(!worldFile,'Lighting fixture uses its own authoring scene');
    const beacon=template.parts.find(p=>p.id==='beacon');
    beacon.light={kind:'Spot',color:'#ffd1a1',range:48,brightness:10,angle:90,face:'Bottom',shadows:true};
    beacon.roughness=.25;beacon.metalness=.4;
}
if(worldHash===buildTestHash)template.name='Epik Build Test';
const builtInTerrain=worldHash===terrainTestHash;
if(builtInTerrain)assert.equal(process.argv[6],'player','Use a Studio authoring fixture to exercise Play');
const thumbnail = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAvMB9UHSTzUAAAAASUVORK5CYII=';
const creator = 'kaynem12', visitor = 'StudioGuest';
const users = [creator,visitor].map((username,i)=>({_id:String(900+i),playerId:900+i,username,data:{},policyAcceptance:{version:'2026-10-12'}}));
const counterSeeds = [{_id:'build-collaboration-indexes-v2',ready:true},{_id:'published-place-ids-v1',ready:true,value:0}];
const seed = {users,counters:counterSeeds};
const secret = randomBytes(40).toString('hex');
const sessions = new Map();
const ticketIds = new Set();
const roomStarts = [];
const slow=process.env.EPIK_SLOW_CLIENT==='1';
const wire=[];
const graphics=soak || process.argv[2]==='--gui';
const outfit=soak?await (await import('./check-avatar-fixture.mjs')).avatarFixture(resolve(process.argv[5])):null;
assert(process.argv.length === (soak?7:graphics?5:process.argv[2]?3:2), 'Usage: node check-studio-game.mjs [studio_peer | --gui EpikBlox output-directory | --avatar-soak EpikBlox output-directory fixture-directory studio/player/both]');
const events=[];
const requests=[];
let requestSequence=0;
let resumeCookie;
let roomPort;
let game;
let gameLogs = '';
let replicatedPlayers = [];
let db = memoryDB(seed), mongo;
const database = (_env,run)=>run(db);
const env = {MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/',MULTIPLAYER_SECRET:secret};
const peers = new Set();
const service = http.createServer(async (req,res)=>{
    let audit;
    try {
        let body='';
        for await (const chunk of req) {body+=chunk;assert(body.length<1600000);}
        const request = new Request(origin+req.url,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body})});
        const path = new URL(request.url).pathname;
        if(soak){
            // Route templates only. Never include a cookie, query, ticket or response body.
            audit={seq:++requestSequence,method:req.method,path:path.replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi,':id'),status:0};
            requests.push(audit);if(requests.length>96)requests.shift();
        }
        const resumed=path==='/api/me'&&!req.headers.cookie&&resumeCookie;
        if(resumed)resumeCookie=null;
        const user = sessions.get(/(?:^|;\s*)fixture=([\da-f]+)/.exec(req.headers.cookie||resumed||'')?.[1]);
        let result;
        if (path==='/login' && req.method==='POST') {
            const input = new URLSearchParams(body);
            const account = users.find(a=>a.username===input.get('identifier'));
            assert(account && input.get('password')==='fixture-only');
            const cookie=randomBytes(24).toString('hex');sessions.set(cookie,account);
            result=new Response(null,{status:303,headers:{location:'/home','set-cookie':`fixture=${cookie}; HttpOnly; Path=/`}});
        } else if (path==='/api/me') result=Response.json(user?{loggedIn:true,username:user.username}:{loggedIn:false});
        else if(path==='/api/account/session/persist') result=Response.json({saved:!!user},{status:user?200:401});
        else if(outfit && (path==='/api/avatar-profile'||path.startsWith('/api/catalog/creations/'))) result=await outfit.respond(path)||Response.json({error:'Missing archived item'},{status:404});
        else if(path==='/api/avatar-profile' && graphics) result=Response.json({profile:{username:new URL(request.url).searchParams.get('user'),face:'Smile',equippedItems:[]},items:[]});
        else if(path.startsWith('/api/build/')) {
            result = await handleBuild(request,env,async()=>user,database);
            if (path==='/api/build/internal/publication' && result.ok) roomStarts.push(JSON.parse(body));
        } else if(path.startsWith('/api/community-games/')) result=await handleCommunityGames(request,env,database);
        else if(path==='/api/multiplayer-ticket') {
            result=await handleMultiplayerTicket(request,env,async()=>user,database);
            if(result.ok){
                const ticket=await result.json();
                const id=JSON.parse(Buffer.from(ticket.token.split('.')[0],'base64url').toString()).jti;
                assert(id && !ticketIds.has(id),'Ticket was reused');ticketIds.add(id);
                result=Response.json({...ticket,server:`ws://127.0.0.1:${roomPort}/`});
            }
        } else if(path==='/api/internal/moderation' && await verifyModerationRequest(secret,body,request.headers,'status')) {
            result=Response.json({accounts:JSON.parse(body).ids.map(id=>({id,banned:false,version:0}))});
        } else result=Response.json({error:'Unknown fixture route'},{status:404});
        if(audit)audit.status=result.status;
        if(resumed) result.headers.set('Set-Cookie',resumed+'; HttpOnly; Path=/');
        const bytes=Buffer.from(await result.arrayBuffer());
        if(graphics && result.ok){const key=req.method+' '+path;events.push({key,value:/^(PUT|GET) \/api\/build\/(?:v[234]\/)?games\/[\da-f-]+$/.test(key)||key.endsWith('/publish')?JSON.parse(bytes):null});}
        res.writeHead(result.status,Object.fromEntries(result.headers));res.end(bytes);
    } catch(error) {if(audit)audit.status=500;res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:error.message}));console.error('Fixture error',req.method,req.url,error);}
});
let origin;
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;};
async function waitFor(predicate,message,diagnostics=()=>'',timeout=12000) {
    const end=Date.now()+timeout;
    do {if(await predicate()) return;await delay(40);} while(Date.now()<end);
    throw Error(`${message}: ${diagnostics()}`);
}
async function startGame() {
    gameLogs='';
    const reserve=http.createServer();roomPort=await listen(reserve);await new Promise(r=>reserve.close(r));
    game=spawn(process.execPath,[...(graphics?['--import',new URL('./check-studio-world-tap.mjs',import.meta.url).href]:[]),...(slow?['--import',new URL('./check-slow-wire.mjs',import.meta.url).href]:[]),'server.js',...(soak?['--avatar-soak']:[])],{cwd:resolve(root,'multiplayer-server'),stdio:['ignore','pipe','pipe',...((graphics||slow)?['ipc']:[])],env:{...process.env,HOST:'127.0.0.1',PORT:String(roomPort),WEBSITE_ORIGIN:origin,API_ORIGIN:origin,PUBLIC_ORIGIN:origin,MONGODB_URI:'',MONGO_URL:'',MONGODB_URL:'',MULTIPLAYER_SECRET:secret}});
    if(slow)game.on('message',m=>{if(m.wire){wire.push(m.wire);console.log(JSON.stringify(m));}});
    if (graphics) game.on('message', message=>{
        if(message.closed){events.push({key:'WS close'});replicatedPlayers=[];}
        else if(Array.isArray(message.players))replicatedPlayers=message.players;
    });
    for(const stream of [game.stdout,game.stderr]) stream.on('data',part=>{gameLogs=(gameLogs+part).slice(-24000);});
    await waitFor(()=>{if(game.exitCode!==null)throw Error(gameLogs);return gameLogs.includes('is ready');},'Game server failed to start',()=>gameLogs);
}
async function stopGame(){if(!game)return;const child=game;game=null;if(child.exitCode===null&&child.signalCode===null){const stopped=once(child,'exit');child.kill();const timer=setTimeout(()=>child.kill('SIGKILL'),5000);try{await stopped;}finally{clearTimeout(timer);}}}
async function login(name) {
    const response=await fetch(origin+'/login',{method:'POST',redirect:'manual',body:new URLSearchParams({identifier:name,password:'fixture-only'})});
    assert.equal(response.status,303);return response.headers.get('set-cookie').split(';')[0];
}
async function request(path,method,cookie,body,expected=200){
    const result=await fetch(origin+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','User-Agent':'EpikbloxApp/Desktop/1.290.11430 EpikbloxNativeRust/0.4.8'},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await result.text();assert.equal(result.status,expected,`${method} ${path} ${text.slice(0,280)}`);return text?JSON.parse(text):null;
}
const binary=process.argv[2]?resolve(process.argv[2]):resolve(root,'native-rust/target/release/examples/studio_peer'+(process.platform==='win32'?'.exe':''));
function peer(account,gameId){
    const child=spawn(binary,[origin,account,gameId],{stdio:['pipe','pipe','pipe']});
    const state={child,history:[],latest:null,stderr:'',error:null,seq:0};peers.add(state);
    child.on('error',e=>state.error=e);
    child.stderr.on('data',s=>state.stderr=(state.stderr+s).slice(-4000));
    createInterface({input:child.stdout}).on('line',line=>{try{state.latest=JSON.parse(line);state.seq++;if(slow){const label=state.latest.color || state.latest.failure;if(label && state.history.at(-1)!==label)state.history.push(label);}}catch{state.stderr+=line;}});
    return state;
}
async function expectPeer(p,predicate,message){
    await waitFor(()=>{
        if(p.error)throw p.error;
        if(p.latest?.failure || p.child.exitCode!==null)throw Error(`${message}: ${JSON.stringify(p.latest)} ${p.stderr} ${gameLogs}`);
        return p.latest && predicate(p.latest);
    },message,()=>`${JSON.stringify(p.latest)} ${p.stderr} ${gameLogs}`);
    return p.latest;
}
async function quit(p){
    if(p.child.exitCode===null && p.child.signalCode===null){const ended=once(p.child,'exit');p.child.stdin.end('exit\n');const timer=setTimeout(()=>p.child.kill(),3000);try{await ended;}finally{clearTimeout(timer);}}
    peers.delete(p);
}
const green='#45b86c',blue='#0088ff',red='#b54747';
const joined=(color,count,name)=>state=>state.color===color && state.players.length===count && state.ui.includes(`Welcome, ${name}!`);
const verifyPrivate=data=>{const s=JSON.stringify(data);assert(!s.includes('BeaconController')&&!s.includes('on PlayerRemoving')&&!s.includes(secret),'Client received server-only authoring data');};

try {
    if(!process.argv[2]) execFileSync(process.env.CARGO||'cargo',['build','--release','--locked','--no-default-features','--manifest-path',resolve(root,'native-rust/Cargo.toml'),'--example','studio_peer'],{stdio:'inherit'});
    if(process.env.EPIK_TEST_MONGODB_URI){
        const {MongoClient}=await import('mongodb');mongo=new MongoClient(process.env.EPIK_TEST_MONGODB_URI);await mongo.connect();db=mongo.db('epik_studio_test_'+randomBytes(8).toString('hex'));await db.collection('users').insertMany(users);await db.collection('counters').insertMany(counterSeeds);
    }
    origin='http://127.0.0.1:'+await listen(service);await startGame();
    const editor=await login(creator);
    const draft=await request('/api/build/v2/games','POST',editor,{name:template.name},201);
    if(slow) {
        const pub=await request('/api/build/v2/games/'+draft.id+'/publish','POST',editor,{name:template.name,world:template,revision:draft.revision,thumbnail});
        const {checkSlowClient}=await import('./check-slow-client.mjs');
        await checkSlowClient({gameId:'community:'+pub.placeId+':'+pub.revision,creator,visitor,peer,quit,expectPeer,joined,wire});
    } else if(soak) {
        const {runAvatarSoak}=await import('./check-avatar-soak.mjs');
        let playerGameId=template.gameId;
        if(!builtInTerrain){
            const savePath='/api/build/'+testVersion+'/games/'+draft.id;
            const publication=await request(savePath+'/publish','POST',editor,{world:template,name:template.name,revision:draft.revision,thumbnail});
            const read=await request('/api/build/games/'+draft.id,'GET',editor);
            assert.deepEqual(read.world.parts.map(p=>p.id),template.parts.map(p=>p.id));
            playerGameId='community:'+publication.placeId+':'+publication.revision;
        }
        await runAvatarSoak({origin,binary:resolve(process.argv[3]),out:resolve(process.argv[4]),mode:process.argv[6],world:{name:template.name,sha256:worldHash,parts:template.parts.length},outfit,creator,draft,playerGameId,events,requests,
            resume(){resumeCookie=editor;},replicated:()=>replicatedPlayers,
            async colors(value){users[0].data.bodyColors=value;await db.collection('users').updateOne({_id:users[0]._id},{$set:{'data.bodyColors':value}});}});
    }else if(graphics){
        const {checkWindows}=await import('./check-studio-window.mjs');
        const observed=(key,pattern)=>key||pattern?events.find(e=>key?e.key===key:pattern.test(e.key)):events;
        const visitorCookie=await login(visitor);
        await checkWindows({origin,editor,draft,request,creator,replicated:()=>replicatedPlayers,resume:other=>{resumeCookie=other?visitorCookie:editor;},observed,binary:resolve(process.argv[3]),out:process.argv[4]});
    }else{
    const path=`/api/build/games/${draft.id}`;
    const writePath=`/api/build/${testVersion}/games/${draft.id}`;
    const edits=[{id:'beacon',before:null,after:template.parts.find(p=>p.id==='beacon')},{id:'$scripts',before:[],after:template.scripts}];
    const saved=await request(writePath+'/edits','POST',editor,{operationId:'create-join-beacon',edits});
    assert.equal(saved.world.parts.length,3);assert.deepEqual(saved.world.scripts,template.scripts);
    const pristine=structuredClone(saved.world);
    const preview=await request((lightingTest?writePath:path)+'/preview','POST',editor,{name:template.name,world:pristine},201);
    const test=peer(creator,preview.gameId);await expectPeer(test,joined(green,1,creator),'Studio Play test did not run the published controller and scripts');
    await request(`/api/build/previews/${preview.id}/stop`,'POST',editor,{});
    await waitFor(()=>test.latest?.failure||test.child.exitCode!==null,'Stopped preview remained connected',()=>JSON.stringify(test.latest),30000);await quit(test);
    const unchanged=await request(path,'GET',editor);assert.deepEqual(unchanged.world,pristine);assert.equal(unchanged.revision,saved.revision);
    const published=await request(writePath+'/publish','POST',editor,{name:template.name,revision:saved.revision,thumbnail,world:pristine});
    const publicPath=`/api/community-games/${published.placeId}`;
    const gameId=`community:${published.placeId}:${published.revision}`;
    verifyPrivate(await request(publicPath,'GET',''));const playerMap=await request(publicPath+`/map?revision=${published.revision}`,'GET','');verifyPrivate(playerMap);
    if(lightingTest){const beacon=playerMap.parts.find(p=>p.id==='beacon');assert.deepEqual(beacon.light,pristine.parts.find(p=>p.id==='beacon').light);assert.equal(beacon.roughness,.25);}
    const a=peer(creator,gameId);const first=await expectPeer(a,joined(green,1,creator),'First player did not see the first join event');
    assert(Math.hypot(first.position[0],first.position[2])<1.2 && Math.abs(first.position[1]-.55)<1,'Player missed the Studio spawn');
    a.child.stdin.write('forward\n');await expectPeer(a,s=>s.authority[2]>7.3 && s.position[2]>7.3 && s.ack>10,'Controller did not move the server character');
    await delay(650);const blocked=await expectPeer(a,s=>s.ack>35,'Missing movement acknowledgements');
    assert(blocked.authority[2]<9.55 && blocked.position[2]<9.55 && blocked.position[1]>-.1,'Walked through the beacon or baseplate');a.child.stdin.write('stop\n');
    const b=peer(visitor,gameId);await Promise.all([expectPeer(a,joined(blue,2,creator),'First player missed second join change'),expectPeer(b,joined(blue,2,visitor),'Late joiner missed current state')]);
    const seen=b.latest.players.find(p=>p.name===creator);assert(seen && seen.p[2]>7.3,'Observer missed authoritative movement');
    await quit(b);await expectPeer(a,joined(red,1,creator),'PlayerRemoving did not replicate or clean up the character');
    const back=peer(visitor,gameId);await Promise.all([expectPeer(a,joined(blue,2,creator),'Second join was not observed'),expectPeer(back,joined(blue,2,visitor),'Rejoining player missed state/UI')]);
    await Promise.all([quit(a),quit(back)]);await stopGame();await startGame();
    const restarted=peer(visitor,gameId);await expectPeer(restarted,joined(green,1,visitor),'New server did not load the exact published revision');assert.equal(restarted.latest.game,gameId);await quit(restarted);
    assert(roomStarts.filter(s=>s.placeId===published.placeId && s.revision===published.revision).length>=2,'Game restart reused stale server state');
    const final=await request(path,'GET',editor);assert.deepEqual(final.world,pristine);
    console.log(JSON.stringify({database:mongo?'mongodb-replica-set':'transactional-memory-fixture',gameId,previewStopped:true,independentNativeProcesses:5,spawn:first.position,blockedAt:blocked.authority,privateRoomLoads:roomStarts.length,distinctTickets:ticketIds.size,localUi:true,joinLeaveRejoin:true,serverRestart:true}));
    }
} finally {
    await Promise.allSettled([...peers].map(quit));await stopGame();service.closeAllConnections();if(service.listening)await new Promise(r=>service.close(r));if(mongo){try{await db.dropDatabase();}finally{await mongo.close();}}
}
