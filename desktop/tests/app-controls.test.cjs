const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {SITE}=require('../routing.cjs'),{bindUpdateIPC,configureWindowControls}=require('../app-controls.cjs');
test('only the current same-site main frame can use the limited update controls',()=>{
 const handlers={},mainFrame={url:SITE+'/home/'},contents={mainFrame},window={webContents:contents};let checks=0,installs=0,continued=0;
 bindUpdateIPC({ipcMain:{handle:(name,fn)=>handlers[name]=fn},getWindow:()=>window,getUpdates:()=>({getState:()=>({phase:'current'}),check:()=>checks++,applyWhenSafe:()=>{installs++;return true;}}),onContinueStartup:()=>{continued++;return true;}});
 const valid={sender:contents,senderFrame:mainFrame};assert.equal(handlers['epik:update-state'](valid).phase,'current');handlers['epik:update-check'](valid);handlers['epik:update-install'](valid);assert.equal(checks,1);assert.equal(installs,1);
 handlers['epik:update-continue'](valid);assert.equal(continued,1);
 for(const event of [{sender:{},senderFrame:mainFrame},{sender:contents,senderFrame:{url:SITE+'/home/'}},{sender:contents,senderFrame:{url:'https://www.youtube.com/embed/x'}}]){assert.throws(()=>handlers['epik:update-install'](event));assert.throws(()=>handlers['epik:update-continue'](event));}
 mainFrame.url='https://untrusted.example/';assert.throws(()=>handlers['epik:update-check'](valid));assert.equal(checks,1);assert.equal(installs,1);
});
test('app context menu and fullscreen shortcuts are blocked without blocking normal game input',()=>{
 const win=new EventEmitter();win.webContents=new EventEmitter();let prevented=0,exits=0;win.setFullScreen=v=>{assert.equal(v,false);exits++;};configureWindowControls(win);
 const event={preventDefault:()=>prevented++};win.emit('system-context-menu',event);win.webContents.emit('context-menu',event);win.webContents.emit('before-input-event',event,{type:'keyDown',key:'F11'});win.webContents.emit('before-input-event',event,{type:'keyDown',key:'Enter',alt:true});win.webContents.emit('before-input-event',event,{type:'keyDown',key:'w'});assert.equal(prevented,4);
 win.emit('enter-full-screen');win.webContents.emit('enter-html-full-screen');assert.equal(exits,2);
});
