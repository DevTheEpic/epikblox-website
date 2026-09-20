import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../epikblox-blank/public/classic-loading.js',import.meta.url),'utf8');
function fixture(){
 const elements=new Map(),events=new Map();let timeout;
 const get=id=>{if(!elements.has(id))elements.set(id,{hidden:false,dataset:{},textContent:'',setAttribute(k,v){this[k]=v;},addEventListener(){}});return elements.get(id);};
 const window={};vm.runInNewContext(source,{window,document:{getElementById:get},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),setTimeout:fn=>{timeout=fn;return 1;},clearTimeout:()=>{timeout=null;},location:{reload(){}}});
 return {loading:window.epikLoading,get,events,expire:()=>timeout?.()};
}
test('join screen survives stages, exposes slow-connection recovery, and only hides on ready',()=>{
 const {loading,get,expire}=fixture();loading.stage('Loading the game...');loading.count(702);
 assert.equal(get('classic-loading-count').textContent,'Bricks: 702   Connectors: 0');assert.equal(get('classic-loading').hidden,false);
 expire();assert.equal(get('classic-loading-actions').hidden,false);
 loading.world();assert.equal(get('classic-loading').dataset.world,'true');loading.ready();assert.equal(get('classic-loading').hidden,true);
 loading.stage('Reconnecting...');assert.equal(get('classic-loading').hidden,false);assert.equal(get('classic-loading-actions').hidden,true);
 loading.ready();assert.equal(loading.state,'ready');
});
test('fatal load failure cannot be hidden by a late welcome callback; messages stay plain text',()=>{
 const {loading,get}=fixture();loading.fail('<bad> network failed');loading.ready();loading.stage('Joining');
 assert.equal(loading.state,'error');assert.equal(get('classic-loading').hidden,false);
 assert.equal(get('classic-loading-help').textContent,'<bad> network failed');assert.equal(get('classic-loading-actions').hidden,false);
});
test('joining intercepts movement keys while leaving keyboard navigation available',()=>{
 const {loading,events}=fixture();let blocked=0;
 const key=events.get('keydown');key({key:'w',stopImmediatePropagation(){blocked++;}});key({key:'Tab',stopImmediatePropagation(){blocked++;}});
 assert.equal(blocked,1);loading.ready();key({key:'w',stopImmediatePropagation(){blocked++;}});assert.equal(blocked,1);
});
