const test=require('node:test'),assert=require('node:assert/strict');
const {createStartupGate,startupHTML,startupScript}=require('../startup.cjs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('startup immediately checks and waits for an available update before opening Home',async t=>{
 let checks=0,opened=0,finishDownload;
 const gate=createStartupGate({updates:{check:()=>{checks++;return new Promise(resolve=>finishDownload=resolve);}},onContinue:()=>opened++});t.after(()=>gate.dispose());
 await tick();assert.equal(checks,1);assert.equal(opened,0);
 gate.observe({phase:'downloading',percent:34});assert.equal(opened,0);
 gate.observe({phase:'installing'});finishDownload();await tick();assert.equal(opened,0);assert.equal(gate.continue(),false);
});
test('an up-to-date or offline startup opens Home once and never blocks startup forever',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let opened=0;
 const gate=createStartupGate({updates:{check:()=>new Promise(()=>{})},onContinue:()=>opened++,inactivity:15,maxWait:50});t.after(()=>gate.dispose());
 await tick();t.mock.timers.tick(25);assert.equal(opened,1);
 gate.observe({phase:'current'});gate.continue();assert.equal(opened,1);
 let recovered=0;const current=createStartupGate({updates:{check:async()=>{}},onContinue:()=>recovered++});t.after(()=>current.dispose());
 await tick();assert.equal(recovered,1);
});
test('installation errors recover, progress extends the idle deadline and the total wait stays bounded',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let opened=0;
 const gate=createStartupGate({updates:{check:()=>new Promise(()=>{})},onContinue:()=>opened++,inactivity:35,maxWait:65});t.after(()=>gate.dispose());
 await tick();t.mock.timers.tick(20);gate.observe({phase:'downloading',percent:20});
 t.mock.timers.tick(20);assert.equal(opened,0);gate.observe({phase:'downloading',percent:40});
 t.mock.timers.tick(40);assert.equal(opened,1);
 let recovered=0;const failed=createStartupGate({updates:{check:()=>new Promise(()=>{})},onContinue:()=>recovered++});t.after(()=>failed.dispose());
 failed.observe({phase:'installing'});failed.observe({phase:'error'});assert.equal(recovered,1);
});
test('startup cancellation is explicit and disposal cancels pending navigation',async()=>{
 let opened=0;const gate=createStartupGate({updates:{check:()=>new Promise(()=>{})},onContinue:()=>opened++,inactivity:10});
 assert(gate.continue());assert.equal(opened,1);gate.dispose();
 const disposed=createStartupGate({updates:{check:async()=>{}},onContinue:()=>opened++});disposed.dispose();await tick();assert.equal(opened,1);
 assert(startupHTML.includes('Content-Security-Policy'));assert(startupHTML.includes('Open current version'));assert(startupScript.includes('continueStartup'));
});
