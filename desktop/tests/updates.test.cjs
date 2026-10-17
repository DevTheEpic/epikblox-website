const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {installUpdates}=require('../updates.cjs');
test('updates download automatically but never restart an active game or Build session',async t=>{
 const updater=new EventEmitter();let checks=0,restarts=0,playing=true;
 updater.checkForUpdates=async()=>{checks++;};updater.quitAndInstall=(silent,reopen)=>{assert(silent&&reopen);restarts++;};
 const control=installUpdates({updater,app:{isPackaged:true},platform:'win32',isPlaying:()=>playing,getWindow:()=>null});t.after(()=>control.dispose());
 await control.check();assert.equal(checks,1);assert(updater.autoDownload);assert(updater.autoInstallOnAppQuit);assert.equal(updater.allowDowngrade,false);
 updater.emit('update-downloaded');assert.equal(restarts,0);assert.equal(control.applyWhenSafe(),false);
 playing=false;assert(control.applyWhenSafe());assert.equal(restarts,1);control.applyWhenSafe();assert.equal(restarts,1);
});
test('network errors do not prevent startup and checks never overlap',async t=>{
 const updater=new EventEmitter();let reject,checks=0;
 updater.checkForUpdates=()=>{checks++;return new Promise((_,r)=>reject=r);};
 const control=installUpdates({updater,app:{isPackaged:true},platform:'win32',isPlaying:()=>false,getWindow:()=>null});t.after(()=>control.dispose());
 const pending=control.check();await control.check();assert.equal(checks,1);reject(Error('offline'));await pending;updater.emit('error',Error('bad checksum'));assert.equal(control.applyWhenSafe(),false);
});
test('download failure stays inside the check, prevents overlap, and retries automatically',async t=>{
 const updater=new EventEmitter();let reject,checks=0;
 updater.checkForUpdates=async()=>{checks++;return checks===1?{downloadPromise:new Promise((_,r)=>reject=r)}:{};};
 const states=[],control=installUpdates({updater,app:{isPackaged:true,getVersion:()=> '1.2.3'},platform:'win32',isPlaying:()=>false,getWindow:()=>null,onState:s=>states.push(s),logger:{warn(){}},delay:100000,retryDelay:15});t.after(()=>control.dispose());
 const pending=control.check();await Promise.resolve();await control.check();assert.equal(checks,1);
 reject(Error('download interrupted'));await pending;assert.equal(control.getState().phase,'error');
 await new Promise(r=>setTimeout(r,35));assert.equal(checks,2);assert(states.some(s=>s.phase==='error'));assert.equal(control.getState().version,'1.2.3');
});
test('installer launch failure remains retryable and disposal removes all listeners',async()=>{
 const updater=new EventEmitter();let attempts=0;
 updater.checkForUpdates=async()=>({});updater.quitAndInstall=()=>{if(++attempts===1)throw Error('locked');};
 const control=installUpdates({updater,app:{isPackaged:true},platform:'win32',isPlaying:()=>false,getWindow:()=>null,logger:{warn(){}}});
 updater.emit('update-downloaded',{version:'1.2.4'});assert.equal(control.getState().phase,'error');assert.equal(control.applyWhenSafe(),true);assert.equal(attempts,2);
 control.dispose();for(const event of ['error','update-downloaded','download-progress','update-available'])assert.equal(updater.listenerCount(event),0);
});
test('electron-updater emits installer errors without throwing and the verified download remains retryable',t=>{
 const updater=new EventEmitter();let attempts=0,checks=0;
 updater.checkForUpdates=async()=>{checks++;return{};};updater.quitAndInstall=()=>{if(++attempts===1)updater.emit('error',Error('installer temporarily locked'));};
 const control=installUpdates({updater,app:{isPackaged:true},platform:'win32',isPlaying:()=>false,getWindow:()=>null,logger:{warn(){}}});t.after(()=>control.dispose());
 updater.emit('update-downloaded',{version:'1.290.1'});assert.equal(control.getState().phase,'error');
 assert.equal(control.applyWhenSafe(),true);assert.equal(attempts,2);assert.equal(checks,0);assert.equal(control.getState().phase,'installing');
});
