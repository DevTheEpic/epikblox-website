const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('../../node_modules/jsdom');
const source=fs.readFileSync('client/display-shortcuts129.js','utf8');
async function fixture(native=false){
 const d=new JSDOM('<!doctype html><html><head></head><body><div id="hud"><input></div><div><canvas></canvas></div></body></html>',{url:'https://epikblox-website.justusguy421.workers.dev/play/fencing/',runScripts:'outside-only'}),w=d.window;
 let cb=()=>{},state=false,closed=0;
 if(native)w.epikFullscreen={subscribe(fn){cb=fn;return()=>{cb=()=>{};}},state:async()=>state};
 w.eval(source);await new Promise(r=>setTimeout(r,0));
 const runtime={canvas:w.document.querySelector('canvas'),joined:true,hud:{menu:{close(){closed++;}}}};
 const key=(key,opts={})=>w.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}));
 return{d,w,runtime,key,closed:()=>closed,fullscreen(value){state=value;cb(value);},close(){w.epikDisplayShortcuts129?.destroy();w.close();}};
}
test('F10 hides and restores game UI, consumes repeat, and stops the former graphics handler',async()=>{
 const f=await fixture();let graphics=0;f.w.addEventListener('keydown',e=>{if(e.key==='F10')graphics++;});f.w.epikDisplayShortcuts129.bindGame(f.runtime);f.w.document.querySelector('input').focus();
 assert.equal(f.key('F10'),false);assert.equal(f.w.epikDisplayShortcuts129.hidden,true);assert.equal(f.closed(),1);assert.equal(f.w.document.activeElement,f.w.document.body);assert.equal(f.w.document.querySelector('[role=status]').textContent,'Press F10 to regain GUI');assert.equal(f.w.document.documentElement.dataset.epikGuiHidden,'true');assert(f.runtime.canvas.hasAttribute('data-epik-game-canvas129'));
 f.key('F10',{repeat:true});assert.equal(f.w.epikDisplayShortcuts129.hidden,true);assert.equal(graphics,0);assert.equal(f.key('w'),true);assert.equal(f.key('Enter'),false);f.key('F10');assert.equal(f.w.epikDisplayShortcuts129.hidden,false);assert.equal(f.w.document.querySelector('[role=status]').hidden,true);f.close();
});
test('F10 leaves browsing/loading and modified shortcuts alone; disposing restores UI and removes canvas marker',async()=>{
 const f=await fixture();assert.equal(f.key('F10'),true);f.runtime.joined=false;f.w.epikDisplayShortcuts129.bindGame(f.runtime);f.key('F10');assert.equal(f.w.epikDisplayShortcuts129.hidden,false);f.runtime.joined=true;f.key('F10',{ctrlKey:true});assert.equal(f.w.epikDisplayShortcuts129.hidden,false);f.key('F10');f.w.epikDisplayShortcuts129.clearGame(f.runtime);assert.equal(f.w.document.documentElement.dataset.epikGuiHidden,undefined);assert(!f.runtime.canvas.hasAttribute('data-epik-game-canvas129'));assert.equal(f.key('F10'),true);f.close();
});
test('native F11 notice follows actual entry, clears on exit, and F10 host broadcasts toggle once',async()=>{
 const f=await fixture(true);assert(!f.w.document.querySelector('[role=status]'));f.fullscreen(true);const toast=f.w.document.querySelector('[role=status]');assert.equal(toast.textContent,'Press F11 to exit Fullscreen');f.fullscreen(false);assert(toast.hidden);f.w.epikDisplayShortcuts129.bindGame(f.runtime);f.w.dispatchEvent(new f.w.Event('epik-toggle-gui129'));assert(f.w.epikDisplayShortcuts129.hidden);f.w.dispatchEvent(new f.w.Event('epik-toggle-gui129'));assert(!f.w.epikDisplayShortcuts129.hidden);f.close();
});
test('browser F11 handles entry, exit, repeats and API rejection without a false success',async()=>{
 const f=await fixture();let state=false,calls=0;Object.defineProperty(f.w.document,'fullscreenElement',{get:()=>state?f.w.document.documentElement:null});f.w.document.documentElement.requestFullscreen=async()=>{calls++;state=true;f.w.document.dispatchEvent(new f.w.Event('fullscreenchange'));};f.w.document.exitFullscreen=async()=>{state=false;f.w.document.dispatchEvent(new f.w.Event('fullscreenchange'));};f.key('F11');await new Promise(r=>setTimeout(r,0));assert.equal(calls,1);assert.equal(f.w.document.querySelector('[role=status]').textContent,'Press F11 to exit Fullscreen');f.key('F11',{repeat:true});assert.equal(calls,1);f.key('F11');await new Promise(r=>setTimeout(r,0));assert(!state);f.w.document.documentElement.requestFullscreen=async()=>{throw Error('denied');};f.key('F11');await new Promise(r=>setTimeout(r,0));assert.equal(f.w.document.querySelector('[role=status]').textContent,'Fullscreen is unavailable.');f.close();
});
test('module initialization is idempotent across theme and host injection',async()=>{const f=await fixture();const api=f.w.epikDisplayShortcuts129;f.w.eval(source);assert.equal(f.w.epikDisplayShortcuts129,api);api.bindGame(f.runtime);f.key('F10');assert(api.hidden);assert.equal(f.w.document.querySelectorAll('[role=status]').length,1);f.close();});
