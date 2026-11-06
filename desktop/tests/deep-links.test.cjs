const test=require('node:test'),assert=require('node:assert/strict');
const {parseLaunchLink,createLaunchQueue}=require('../deep-links.cjs');
const origin='https://epikblox-website.justusguy421.workers.dev';
test('official and community games launch only packaged game routes',()=>{
 assert.equal(parseLaunchLink('epikblox://play?game=terrian-test'),origin+'/play/terrian-test/');
 assert.equal(parseLaunchLink('epikblox://play?game=community%3A12'),origin+'/play/community/12/');
 const id='12345678-1234-1234-1234-123456789abc';
 assert.equal(parseLaunchLink('epikblox://play?game=doomspire&serverId='+id),origin+'/play/doomspire/?serverId='+id);
});
test('deep links reject paths, commands, credentials, duplicate fields and arbitrary hosts',()=>{
 for(const value of ['https://example.com','epikblox://evil?game=test','epikblox://user@play?game=test','epikblox://play/admin?game=test','epikblox://play?game=test&url=https://evil.test','epikblox://play?game=test&game=fencing','epikblox://play?game=../../admin','epikblox://play?game=test#token','epikblox://play?game=test&serverId=bad','epikblox://play?game=community:0','epikblox://play?game=test&token=secret'])assert.equal(parseLaunchLink(value),null,value);
});
test('launch received before startup stays queued and is consumed once',()=>{
 let ready=false;const loads=[],q=createLaunchQueue({load:u=>loads.push(u),ready:()=>ready});
 assert.equal(q.receive(['app.exe','epikblox://play?game=fencing']),true);assert.equal(loads.length,0);
 ready=true;assert.equal(q.flush(),true);assert.equal(q.flush(),false);assert.deepEqual(loads,[origin+'/play/fencing/']);
 q.receive(['app.exe','epikblox://play?game=doomspire']);assert.equal(loads.length,2);
});
