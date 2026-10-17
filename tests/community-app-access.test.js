import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {nativeAppPlatform} from '../epikblox-blank/public/native-app.js';
import {communityAppClient} from '../src/community-access.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {handleCommunityGames} from '../src/community-games.js';
import {communityGamePage} from '../src/community-game-page.js';
import {POLICY_VERSION} from '../src/community-policy.js';
import {createTicketVerifier} from '../multiplayer-server/join-tickets.js';
import {memoryDatabase} from './helpers/memory-database.js';
import worker from '../src/worker.js';
import {tokenHash} from '../src/totp.js';

const origin='https://epik.test',secret='fixture-community-app-ticket-secret-32-characters';
const env={MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://game.test/'};
const approved={_id:'fixture-player',playerId:40,username:'ExamplePlayer',data:{},policyAcceptance:{version:POLICY_VERSION}};
const appUA=platform=>'Mozilla/5.0 EpikbloxApp/'+platform+'/1.2.3';
const request=(game,ua)=>new Request(origin+'/api/multiplayer-ticket?game='+game,{method:'POST',headers:{Origin:origin,...(ua?{'User-Agent':ua}:{})}});
function fixture(){
  const place={_id:'fixture-place',placeId:12,revision:3,name:'Example Place',creator:'ExamplePlayer',owner:40,world:{version:1,spawn:[0,1,0],parts:[]}};
  const db=memoryDatabase({publishedGames:[place],counters:[{_id:'published-place-ids-v1',value:12,ready:true}]});
  return {place,db,use:(_env,work)=>work(db)};
}
async function issue(game,ua,user=approved,overrides={}){
  const f=fixture();
  return handleMultiplayerTicket(request(game,ua),{...env,...overrides},async()=>user,f.use);
}
function sign(data){const body=Buffer.from(JSON.stringify(data)).toString('base64url');return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');}
const decode=token=>JSON.parse(Buffer.from(token.split('.')[0],'base64url'));
const verify=()=>createTicketVerifier({secret,usedTickets:new Map(),hasGame:()=>true});

test('native platform markers identify Desktop and Android while portable/browser clients remain browser clients',()=>{
  assert.equal(nativeAppPlatform(appUA('Desktop')),'desktop');
  assert.equal(nativeAppPlatform(appUA('Android')),'android');
  for(const ua of ['', 'Mozilla/5.0', 'FakeEpikbloxApp/Desktop/1.2.3', 'EpikbloxApp/Desktop/', 'EpikbloxApp/Browser/1.2.3'])assert.equal(nativeAppPlatform(ua),null);
  const req=request('crossroads',appUA('Desktop'));
  assert.equal(communityAppClient(req),'desktop');
  assert.equal(communityAppClient(req,{PORTABLE_CLIENT:true}),null);
});

test('browser and portable community ticket requests fail with a structured app requirement',async()=>{
  for(const [ua,options] of [[undefined,{}],[appUA('Desktop'),{PORTABLE_CLIENT:true}]]){
    const response=await issue('community:12:3',ua,approved,options);
    assert.equal(response.status,403);assert.equal(response.headers.get('Cache-Control'),'no-store');
    const data=await response.json();assert.equal(data.code,'APP_REQUIRED');assert.equal(data.downloadURL,'/download');
  }
});

test('official games remain playable in browsers and portable clients',async()=>{
  for(const options of [{},{PORTABLE_CLIENT:true}]){
    const response=await issue('crossroads',undefined,approved,options);assert.equal(response.status,200);
    const data=decode((await response.json()).token);assert.equal(data.gameId,'crossroads');assert.equal(data.appClient,undefined);
  }
});

test('authorized Build editors still receive browser, Desktop and Android tickets without an app claim',async()=>{
  const buildId=crypto.randomUUID(),f=fixture();
  f.db.rows.privateBuildGames=[{_id:'40:'+buildId,id:buildId,owner:40}];
  for(const ua of [undefined,appUA('Desktop'),appUA('Android')]){
    const response=await handleMultiplayerTicket(request('build:'+buildId,ua),env,async()=>approved,f.use);
    assert.equal(response.status,200);const {token}=await response.json(),data=decode(token);
    assert.equal(data.appClient,undefined);assert.equal(verify()(token).gameId,'build:'+buildId);
  }
});

test('Desktop and Android receive signed app claims accepted by both multiplayer transports',async()=>{
  for(const platform of ['Desktop','Android']){
    const response=await issue('community:12:3',appUA(platform));assert.equal(response.status,200);
    const {token}=await response.json();assert.equal(decode(token).appClient,platform.toLowerCase());
    // HTTP and websocket admission use this same verifier, including preflight.
    const check=verify();assert.equal(check(token,false,false).gameId,'community:12:3');assert.equal(check(token).gameId,'community:12:3');
    assert.throws(()=>check(token),'single-use tickets stay single-use');
  }
});

test('Render rejects correctly signed community tickets without the supported app claim',async()=>{
  const response=await issue('community:12:3',appUA('Desktop'));
  const data=decode((await response.json()).token);
  for(const appClient of [undefined,'browser',true,'desktop-fake'])assert.throws(()=>verify()(sign({...data,appClient})));
  const {appClient,...withoutApp}=data;
  assert.equal(verify()(sign({...withoutApp,gameId:'crossroads'})).gameId,'crossroads');
  assert.equal(verify()(sign({...withoutApp,gameId:'build:00000000-0000-4000-8000-000000000000'})).gameId,'build:00000000-0000-4000-8000-000000000000');
});

test('app markers do not bypass authentication, moderation, policy, editor permissions or current revisions',async()=>{
  assert.equal((await issue('community:12:3',appUA('Desktop'),null)).status,401);
  const banned=await issue('community:12:3',appUA('Desktop'),{...approved,moderation:{ban:{reason:'Fixture ban'}}});
  assert.equal((await banned.json()).code,'ACCOUNT_BANNED');
  assert.equal((await (await issue('community:12:3',appUA('Desktop'),{...approved,policyAcceptance:undefined})).json()).code,'POLICY_AGREEMENT_REQUIRED');
  assert.equal((await issue('community:12:2',appUA('Desktop'))).status,409);
  assert.equal((await issue('build:00000000-0000-4000-8000-000000000000',appUA('Desktop'))).status,404);
});

test('community details stay available on the web and offer the app instead of browser play',async()=>{
  const f=fixture();
  const response=await handleCommunityGames(new Request(origin+'/games/12/example-place'),{},f.use);
  assert.equal(response.status,200);const html=await response.text();
  assert.match(html,/href="\/download"/);assert.match(html,/Player-made games require the EpikBlox app/);
  assert.doesNotMatch(html,/href="\/play\/community\//);
  assert.match(await (await handleCommunityGames(new Request(origin+'/api/community-games/12'),{},f.use)).text(),/Example Place/);
});

test('direct browser community play returns to details without loading game files; native play retains the engine',async()=>{
  const f=fixture();let assetLoads=0;
  const assets={ASSETS:{fetch:async()=>{assetLoads++;return new Response('<title>Crossroads</title><body data-game="crossroads"></body>');}}};
  const browser=await handleCommunityGames(new Request(origin+'/play/community/12/example-place'),assets,f.use);
  assert.equal(browser.status,302);assert.equal(browser.headers.get('Location'),'/games/12/example-place');assert.equal(assetLoads,0);
  for(const platform of ['Desktop','Android']){
    const response=await handleCommunityGames(new Request(origin+'/play/community/12/example-place',{headers:{'User-Agent':appUA(platform)}}),assets,f.use);
    assert.equal(response.status,200);assert.match(await response.text(),/data-community="12"/);
  }
  assert.equal(assetLoads,2);
  assert.match(communityGamePage({...f.place,playURL:'/play/community/12/example-place'},{app:true}),/href="\/play\/community\/12\/example-place"/);
});

test('real Worker dispatch enforces app-only play and tickets, including portable relay, without restricting official games',async()=>{
  const f=fixture(),session='a'.repeat(43);
  f.db.rows.users=[approved];f.db.rows.sessions=[{_id:'session',userId:approved._id,tokenHash:await tokenHash(session),expiresAt:new Date(Date.now()+600000)}];
  const runtime={...env,USE_DATABASE:work=>work(f.db),ASSETS:{fetch:async()=>new Response('<body data-game="crossroads"></body>')}};
  const call=(path,{ua,post=false,body}={})=>worker.fetch(new Request(origin+path,{method:post?'POST':'GET',headers:{Origin:origin,Cookie:'__Host-epikblox_session='+session,'Content-Type':'application/json',...(ua?{'User-Agent':ua}:{})},...(post?{body:body||'{}'}:{})}),runtime);
  const webTicket=await call('/api/multiplayer-ticket?game=community:12:3',{post:true});
  assert.equal(webTicket.status,403);assert.equal((await webTicket.json()).code,'APP_REQUIRED');
  assert.equal((await call('/play/community/12/example-place')).headers.get('Location'),'/games/12/example-place');
  assert.equal((await call('/play/test/')).status,200);
  assert.equal((await call('/api/multiplayer-ticket?game=crossroads',{post:true})).status,200);
  for(const platform of ['Desktop','Android']){
    const ua=appUA(platform),ticket=await call('/api/multiplayer-ticket?game=community:12:3',{post:true,ua});
    assert.equal(ticket.status,200);assert.equal(decode((await ticket.json()).token).appClient,platform.toLowerCase());
    assert.equal((await call('/play/community/12/example-place',{ua})).status,200);
  }
  const portable=await worker.fetch(new Request(origin+'/api/portable',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session,'User-Agent':appUA('Desktop')},body:JSON.stringify({path:'/api/multiplayer-ticket?game=community:12:3',method:'POST',body:'{}'})}),runtime);
  const relayed=await portable.json();assert.equal(relayed.status,403);assert.equal(JSON.parse(relayed.body).code,'APP_REQUIRED');
});
