// This bridge owns one bounded C++ memory arena. Only copied results escape it.
// Network, account authorization and DOM/WebGL APIs stay in their existing hosts.
import {CPP_CORE_VERSION} from './native/version.js';
let core=null,compiled=null,pending=null,state='idle',attempts=0,retryAfter=0,lastError=null;
const MAX_ATTEMPTS=3,HEIGHT_COUNT=751*751,MATERIAL_COUNT=750*750;
const EXPORTS=['epik_abi_version','epik_buffer','epik_capacity','epik_generate_terrain',
  'epik_png_unfilter','epik_clear_template','epik_has_template_background'];

export function cppCoreStatus(){return {state,attempts,error:lastError,abi:core?1:null};}

// Retain compiled Worker code without allocating the memory arena on Home/API
// requests that do not need any C++ operation.
export function configureCppCore(module){
  if(!(module instanceof WebAssembly.Module))throw Error('Expected compiled C++ module');
  compiled=module;
}

// Cloudflare supplies an already compiled module through its Worker entry point.
export function installCppCore(moduleOrInstance){
  const instance=moduleOrInstance instanceof WebAssembly.Module?new WebAssembly.Instance(moduleOrInstance,{}):moduleOrInstance;
  const e=instance?.exports;
  if(!e||!(e.memory instanceof WebAssembly.Memory)||EXPORTS.some(n=>typeof e[n]!=='function')||e.epik_abi_version()!==1)throw Error('Unsupported C++ core ABI');
  e._initialize?.();
  const start=e.epik_buffer()>>>0,capacity=e.epik_capacity()>>>0;
  if(!capacity||capacity>16*1024*1024||start%16||start+capacity>e.memory.buffer.byteLength)throw Error('Invalid C++ core memory');
  core={exports:e,start,capacity};state='ready';lastError=null;
  return true;
}

export async function loadCppCore({timeoutMs=8000}={}){
  if(core)return true;
  if(typeof WebAssembly==='undefined'){state='unsupported';return false;}
  if(pending)return pending;
  if(attempts>=MAX_ATTEMPTS||Date.now()<retryAfter)return false;
  if(compiled){
    attempts++;
    try{return installCppCore(compiled);}catch{state='fallback';lastError='compile';retryAfter=Date.now()+1000*attempts;return false;}
  }
  const duration=Number.isFinite(timeoutMs)?Math.max(20,Math.min(15000,timeoutMs)):8000;
  const controller=new AbortController();let timer;
  state='loading';attempts++;
  const timedOut=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('C++ core loading timed out'));},duration);});
  const task=(async()=>{
    let bytes;
    if(globalThis.location?.href){
      const url=new URL('/native/epik-core.wasm?v='+CPP_CORE_VERSION,globalThis.location.href);
      const response=await fetch(url,{signal:controller.signal});
      if(!response.ok)throw Error('C++ core unavailable');
      bytes=await response.arrayBuffer();
    }else{
      // A computed import keeps Node-only IO out of browser and Worker bundles.
      const nodeFS='node:fs/promises';
      const {readFile}=await import(nodeFS);
      bytes=await readFile(new URL('../../epikblox-blank/public/native/epik-core.wasm',import.meta.url));
    }
    if(controller.signal.aborted)throw Error('C++ core loading timed out');
    if(bytes.byteLength>1024*1024)throw Error('C++ core exceeds its binary budget');
    const {instance}=await WebAssembly.instantiate(bytes,{});
    if(controller.signal.aborted)throw Error('C++ core loading timed out');
    return installCppCore(instance);
  })();
  pending=Promise.race([task,timedOut]).catch(error=>{
    if(!core){state='fallback';lastError=error?.name==='CompileError'?'compile':'unavailable';retryAfter=Date.now()+1000*attempts;}
    return Boolean(core);
  }).finally(()=>{clearTimeout(timer);pending=null;});
  return pending;
}

function bytes(value){return ArrayBuffer.isView(value)&&value.BYTES_PER_ELEMENT===1?new Uint8Array(value.buffer,value.byteOffset,value.byteLength):null;}
function arena(length){return core&&Number.isSafeInteger(length)&&length>=0&&length<=core.capacity?new Uint8Array(core.exports.memory.buffer,core.start,length):null;}
function failed(){core=null;state='fallback';lastError='runtime';retryAfter=Date.now()+3000;}

export function generateTerrainNative(seed){
  if(!core||!Number.isInteger(seed)||seed<0||seed>0xffffffff)return null;
  const heightBytes=HEIGHT_COUNT*4,storage=arena(heightBytes+MATERIAL_COUNT);if(!storage)return null;
  try{
    if(core.exports.epik_generate_terrain(seed,core.start,core.start+heightBytes)!==0)return null;
    return {heights:new Float32Array(core.exports.memory.buffer,core.start,HEIGHT_COUNT).slice(),
      materialCodes:storage.slice(heightBytes)};
  }catch{failed();return null;}
}

export function unfilterPNGRows(raw,stride,height,bpp){
  const source=bytes(raw);
  if(!source||![stride,height,bpp].every(Number.isSafeInteger)||stride<1||height<1||bpp<1||bpp>stride||stride>4096||height>1024||source.length!==(stride+1)*height)return null;
  const size=stride*height,storage=arena(source.length+size);if(!storage)return null;
  try{
    storage.set(source);
    if(core.exports.epik_png_unfilter(core.start,source.length,core.start+source.length,size,stride,height,bpp)!==0)return null;
    return storage.slice(source.length);
  }catch{failed();return null;}
}

export function clearTemplatePixelsNative(pixels,reference){
  const target=bytes(pixels),ref=bytes(reference);
  if(!target||!ref||target.length!==ref.length||target.length%4||target.length>1024*1024*4)return null;
  const storage=arena(target.length*2);if(!storage)return null;
  try{
    storage.set(target);storage.set(ref,target.length);
    const changed=core.exports.epik_clear_template(core.start,core.start+target.length,target.length);
    if(changed<0)return null;
    if(changed)target.set(storage.subarray(0,target.length));
    return changed;
  }catch{failed();return null;}
}

export function hasTemplateBackgroundNative(pixels,reference){
  const target=bytes(pixels),ref=bytes(reference);
  if(!target||!ref||target.length!==585*559*4||ref.length!==target.length)return null;
  const storage=arena(target.length*2);if(!storage)return null;
  try{
    storage.set(target);storage.set(ref,target.length);
    return core.exports.epik_has_template_background(core.start,core.start+target.length,target.length)===1;
  }catch{failed();return null;}
}
