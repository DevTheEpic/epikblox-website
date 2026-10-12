const test=require('node:test'),assert=require('node:assert/strict');
const {SITE}=require('../routing.cjs');
const {createDesktopNetwork,GAME_SERVER}=require('../network.cjs');
function fixture(){const calls=[];return{calls,send:createDesktopNetwork({fetch:async(...args)=>{calls.push(args);return Response.json({ok:true});}})};}
test('ticket POST recovers Origin only from Electron verified same-site initiator',async()=>{
 const {calls,send}=fixture(),r=new Request(SITE+'/api/multiplayer-ticket',{method:'POST',body:'{}'});r.initiatorOrigin=SITE;
 await send(r);assert.equal(calls[0][0].headers.get('Origin'),SITE);assert.equal(await calls[0][0].text(),'{}');assert.equal(calls[0][1].credentials,'include');
 const hostile=new Request(SITE+'/api/multiplayer-ticket',{method:'POST',headers:{Origin:'https://untrusted.example'},body:'{}'});hostile.initiatorOrigin='https://untrusted.example';
 await send(hostile);assert.equal(calls[1][0].headers.get('Origin'),'https://untrusted.example');
});
test('native HTTPS fallback goes to the existing Render rooms, with game authorization but no account cookie',async()=>{
 const {calls,send}=fixture(),body=JSON.stringify({session:'test-session',sequence:1,messages:[]});
 await send(new Request(SITE+'/api/game-transport',{method:'POST',headers:{Origin:SITE,Cookie:'account=must-not-leak',Authorization:'Bearer test-game-session'},body}));
 const [url,options]=calls[0];assert.equal(url,GAME_SERVER+'/api/game-transport');assert.equal(options.headers.get('Origin'),SITE);assert.equal(options.headers.get('Authorization'),'Bearer test-game-session');assert.equal(options.headers.get('Cookie'),null);assert.equal(options.credentials,'omit');assert.equal(new TextDecoder().decode(options.body),body);assert.equal(options.redirect,'error');
});
test('cross-origin and oversized fallback requests never reach the game server',async()=>{
 const {calls,send}=fixture();for(const origin of ['null','https://untrusted.example'])assert.equal((await send(new Request(SITE+'/api/game-transport',{method:'POST',headers:{Origin:origin},body:'{}'}))).status,403);
 assert.equal((await send(new Request(SITE+'/api/game-transport',{method:'POST',headers:{Origin:SITE},body:'x'.repeat(32769)}))).status,413);assert.equal(calls.length,0);
});
