import test from 'node:test';import assert from 'node:assert/strict';
import {launchLink111} from '../web111/launch.js';
import {clientOnly111} from '../src/client-only111.js';
const origin='https://epikblox-website.justusguy421.workers.dev';
test('website links identify a game and server without credentials',()=>{
 assert.equal(launchLink111('/new/play/terrian-test/',origin),'epikblox://play?game=terrian-test');
 assert.equal(launchLink111('/play/community/12/hello?serverId=12345678-1234-1234-1234-123456789abc',origin),'epikblox://play?game=community%3A12&serverId=12345678-1234-1234-1234-123456789abc');
 for(const value of ['https://other.invalid/play/test','/play/no-such-game','/play/test?serverId=bad','javascript:alert(1)'])assert.equal(launchLink111(value,origin),null);
});
test('direct browser game routes show a launcher; runtime and private web labs are unavailable',async()=>{
 const page=await clientOnly111(new Request(origin+'/play/test/')).text();assert.match(page,/epikblox:\/\/play/);assert(!page.includes('<canvas'));assert(!page.includes('join-game.js'));
 for(const p of ['/game.js','/terrain106.js','/join-game.js','/vendor/rapier/rapier.mjs','/api/gameplay-lab97'])assert.equal(clientOnly111(new Request(origin+p)).status,410);
 for(const p of ['/api/me','/api/signup','/new/games/','/avatar-preview.js','/download/Epikblox.exe'])assert.equal(clientOnly111(new Request(origin+p)),null);
});

test('Build launch links preserve editor IDs and reject extra commands',async()=>{
 assert.equal(launchLink111('/new/build',origin),'epikblox://build');
 const id='12345678-1234-1234-1234-123456789abc';assert.equal(launchLink111('/build?game='+id,origin),'epikblox://build?game='+id);
 assert.equal(launchLink111('/build?game=bad',origin),null);assert.equal(clientOnly111(new Request(origin+'/new/build')).status,200);
 for(const p of ['/build/client.js','/new/build/client.js','/%67ame.js','/physics.js'])assert.equal(clientOnly111(new Request(origin+p)).status,410);
 for(const p of ['/game-page-2017.js','/game-owner76.js','/classic-water.js','/ambience.js','/songs.js'])assert.equal(clientOnly111(new Request(origin+p)),null,'shared website UI '+p);
});

test('shared ticket handler also rejects browser and legacy portable joins before account access',async()=>{
 const {handleMultiplayerTicket}=await import('../src/multiplayer.js');
 for(const [ua,env]of [['Browser',{}],['EpikbloxApp/Desktop/1.290.11417',{PORTABLE_CLIENT:true}]]){
  const r=await handleMultiplayerTicket(new Request(origin+'/api/multiplayer-ticket?game=test',{method:'POST',headers:{Origin:origin,'User-Agent':ua}}),env,()=>assert.fail('browser must not acquire a ticket'));
  assert.equal(r.status,403);assert.equal((await r.json()).code,'APP_REQUIRED');
 }
 const native=await handleMultiplayerTicket(new Request(origin+'/api/multiplayer-ticket?game=test',{method:'POST',headers:{Origin:origin,'User-Agent':'EpikbloxApp/Desktop/1.290.11417'}}),{MULTIPLAYER_SECRET:'x'.repeat(40),MULTIPLAYER_URL:'wss://game.invalid'},async()=>null);
 assert.equal(native.status,401,'native clients still require a valid account');
});
