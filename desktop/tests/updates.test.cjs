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
