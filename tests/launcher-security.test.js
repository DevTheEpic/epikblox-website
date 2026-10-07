import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import path from 'node:path';

for(const filename of ['DOWNLOADS/epikblox-exe/main.js','epikblox-rpc/main.js']){
 test(filename+' permits web links and blocks executable schemes in popups, navigation, redirects and initial config',async()=>{
  const source=await readFile(new URL('../'+filename,import.meta.url),'utf8');
  const run=url=>{
   const handlers={},opened=[],load=[],windowOpen=[];
   class BrowserWindow{constructor(){this.webContents={on:(name,fn)=>{handlers[name]=fn;},setWindowOpenHandler:fn=>windowOpen.push(fn)};}loadURL=url=>load.push(url);}
   const electron={app:{whenReady:()=>({then:fn=>fn()}),on(){}},BrowserWindow,Menu:{setApplicationMenu(){}},shell:{openExternal:url=>{opened.push(url);return Promise.resolve();}}};
   runInNewContext(source,{__dirname:'/fixture',URL,console,process:{platform:'linux'},require:name=>name==='electron'?electron:name==='path'?path:name==='fs'?{readFileSync:()=>JSON.stringify({url})}:{start(){},stop(){},setDetails(){}}});
   return {handlers,opened,load,popup:windowOpen[0]};
  };
  const app=run('https://epik.test/');assert.deepEqual(app.load,['https://epik.test/']);assert.throws(()=>run('http://example.com/'));
  for(const value of ['javascript:alert(1)','file:///tmp/program','data:text/html,test','mailto:test@example.com','epikblox:run','https://user:password@example.com/','not a URL']){
   assert.equal(app.popup({url:value}).action,'deny');
   for(const eventName of ['will-navigate','will-redirect']){let prevented=false;app.handlers[eventName]({preventDefault:()=>prevented=true},value);assert.equal(prevented,true);}
   assert.deepEqual(app.opened,[]);assert.throws(()=>run(value));
  }
  app.popup({url:'https://example.com/game'});assert.deepEqual(app.opened,['https://example.com/game']);
  let prevented=false;app.handlers['will-navigate']({preventDefault:()=>prevented=true},'https://epik.test/catalog');assert.equal(prevented,false);
  app.handlers['will-redirect']({preventDefault:()=>prevented=true},'http://example.com/path');assert.equal(prevented,true);assert.equal(app.opened.at(-1),'http://example.com/path');
 });
}
