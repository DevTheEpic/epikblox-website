import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {brotliDecompressSync} from 'node:zlib';
import {SITE,newer,getBytes} from './download.mjs';
export const CHANNEL='epikblox-files-v1',CHUNK=1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex'),digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const version=s=>typeof s==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(s);
const integer=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const topFiles=new Set(['EpikBlox.exe','EpikUpdater.exe','EpikPresence.exe','EpikRuntime.exe','WebView2Loader.dll','MicrosoftEdgeWebview2Setup.exe','updater.cjs','integrity.json','README.md','LICENSES.txt']);
export function safeName(name){
 if(typeof name!=='string'||name.length>240||(!name.startsWith('engine/')&&!topFiles.has(name)))return false;
 return name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\:\x00-\x1f<>"|?*]/.test(p)&&!/[. ]$/.test(p)&&! /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));
}
export function validateFeed(f){
 if(!f||f.channel!==CHANNEL||!version(f.version)||!f.manifest||!digest(f.manifest.sha256)||!integer(f.manifest.size,4*1024*1024)||!f.manifest.size||f.manifest.path!==`/native-desktop/manifests/${f.manifest.sha256}.json`)throw Error('Invalid update description.');return f;
}
export function validateFiles(m,expectedVersion){
 if(!m||m.format!==CHANNEL||!version(m.version)||m.version!==expectedVersion||!Array.isArray(m.files)||!m.files.length||m.files.length>5000||!integer(m.totalSize,512*1024*1024))throw Error('Invalid file update.');
 const names=new Set(),descriptions=new Map();let total=0;
 for(const f of m.files){
  if(!f||!safeName(f.path)||names.has(f.path.toLowerCase())||!digest(f.sha256)||!integer(f.size,128*1024*1024)||!Array.isArray(f.chunks)||f.chunks.length>128)throw Error('Invalid update file.');names.add(f.path.toLowerCase());let size=0;
  for(let i=0;i<f.chunks.length;i++){const c=f.chunks[i];
   if(!c||!digest(c.sha256)||!integer(c.size,CHUNK)||!c.size||(i<f.chunks.length-1&&c.size!==CHUNK)||!['raw','br'].includes(c.encoding)||!c.download||!digest(c.download.sha256)||!integer(c.download.size,CHUNK+65536)||!c.download.size||c.encoding==='raw'&&c.size!==c.download.size)throw Error('Invalid update chunk.');
   const key=JSON.stringify(c),prior=descriptions.get(c.sha256);if(prior&&prior!==key)throw Error('Inconsistent update chunk.');descriptions.set(c.sha256,key);size+=c.size;
  }
  if(size!==f.size)throw Error('Invalid update file length.');total+=f.size;
 }
 for(const required of ['EpikBlox.exe','EpikUpdater.exe','EpikRuntime.exe','WebView2Loader.dll','updater.cjs','engine/manifest.json','engine/game.js','engine/app-game.html','integrity.json'])if(!names.has(required.toLowerCase()))throw Error('Incomplete app update.');
 if(total!==m.totalSize)throw Error('Invalid update total.');return m;
}
export async function verifiedFile(file,size,sha){
 try{const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==size)return false;const h=createHash('sha256');for await(const b of createReadStream(file))h.update(b);return h.digest('hex')===sha;}catch{return false;}
}
async function safeDirectories(root,relative){
 let current=root;for(const part of relative.split('/').slice(0,-1)){current=path.join(current,part);try{await fs.mkdir(current);}catch(e){if(e.code!=='EEXIST')throw e;}const s=await fs.lstat(current);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Unsafe installed path.');}
}
async function noLinks(root,relative){
 try{let current=root;for(const part of relative.split('/')){current=path.join(current,part);if((await fs.lstat(current)).isSymbolicLink())return false;}return true;}catch{return false;}
}
export async function installedVersion(root){
 const text=await fs.readFile(path.join(root,'current.ini'),'utf8'),v=/^version\s*=\s*([^\r\n]+)\s*$/im.exec(text)?.[1]?.trim();if(!version(v))throw Error('The installed app version could not be read.');return v;
}
async function acquireLock(root){
 const name=path.join(root,'file-update.lock'),token=randomUUID();
 for(let i=0;i<2;i++)try{const f=await fs.open(name,'wx',0o600);await f.writeFile(JSON.stringify({pid:process.pid,token}));await f.close();return async()=>{try{const value=JSON.parse(await fs.readFile(name,'utf8'));if(value.token===token)await fs.unlink(name);}catch{}};}catch(e){
  if(e.code!=='EEXIST')throw e;let old;try{old=JSON.parse(await fs.readFile(name,'utf8'));}catch{throw Error('An update is already starting. Retry shortly.');}
  if(!Number.isInteger(old.pid)||old.pid<1)throw Error('An update is already starting. Retry shortly.');let alive=true;try{process.kill(old.pid,0);}catch(e){if(e.code==='ESRCH')alive=false;}
  if(alive)throw Error('Another EpikBlox update is already running.');await fs.unlink(name);
 }
 throw Error('Could not lock the app for updating.');
}
export async function loadRelease(feed,{fetchImpl=fetch}={}){
 validateFeed(feed);const bytes=await getBytes(SITE+feed.manifest.path,feed.manifest.size,{fetchImpl});if(bytes.length!==feed.manifest.size||hash(bytes)!==feed.manifest.sha256)throw Error('Update description verification failed.');return validateFiles(JSON.parse(bytes.toString('utf8')),feed.version);
}
export async function applyFiles(m,root,{fetchImpl=fetch,status=()=>{},activate=true,beforeActivate=async()=>{}}={}){
 validateFiles(m,m.version);await fs.mkdir(root,{recursive:true});const unlock=await acquireLock(root);
 try{
  const previous=await installedVersion(root);if(!newer(m.version,previous))return {current:true,version:previous,downloadedBytes:0};
  const versions=path.join(root,'versions'),base=path.join(versions,previous),target=path.join(versions,m.version),cache=path.join(root,'Cache','file-chunks');
  for(const dir of [versions,base]){const s=await fs.lstat(dir);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Unsafe installation directory.');}
  await fs.mkdir(target,{recursive:true});if((await fs.lstat(target)).isSymbolicLink())throw Error('Unsafe update directory.');
  await safeDirectories(root,'Cache/file-chunks/placeholder');
  const needed=new Map(),reuse=[],pending=[],summary={version:m.version,previous,reusedFiles:0,reusedChunks:0,cachedChunks:0,downloadedChunks:0,downloadedBytes:0,totalBytes:m.totalSize};
  const cachePath=c=>path.join(cache,c.sha256+'.chunk');
  async function saveChunk(c,bytes){const name=cachePath(c),tmp=name+'.'+randomUUID()+'.partial';await fs.writeFile(tmp,bytes,{mode:0o600,flag:'wx'});await fs.rename(tmp,name);}
  let checked=0;status({type:'progress',message:'Checking installed files…',received:0,total:0});
  for(const f of m.files){
   await safeDirectories(target,f.path);const destination=path.join(target,f.path),source=path.join(base,f.path);
   if(await noLinks(target,f.path)&&await verifiedFile(destination,f.size,f.sha256)){summary.reusedFiles++;continue;}
   if(await noLinks(base,f.path)&&await verifiedFile(source,f.size,f.sha256)){reuse.push({f,source,destination});summary.reusedFiles++;continue;}
   pending.push(f);let handle;try{if(await noLinks(base,f.path)&&(await fs.lstat(source)).isFile())handle=await fs.open(source,'r');}catch{}
   try{for(let i=0;i<f.chunks.length;i++){const c=f.chunks[i];if(needed.has(c.sha256))continue;
    if(await verifiedFile(cachePath(c),c.size,c.sha256)){summary.cachedChunks++;continue;}
    if(handle){const bytes=Buffer.alloc(c.size),read=await handle.read(bytes,0,c.size,i*CHUNK);if(read.bytesRead===c.size&&hash(bytes)===c.sha256){await saveChunk(c,bytes);summary.reusedChunks++;continue;}}
    needed.set(c.sha256,c);
   }}finally{await handle?.close();}
   if(++checked%20===0)status({type:'progress',message:'Checking installed files…',received:0,total:0});
  }
  const queue=[...needed.values()],total=queue.reduce((n,c)=>n+c.download.size,0);let next=0;
  status({type:'progress',message:total?'Downloading changed files…':'Reusing installed files…',received:0,total});
  const downloads=await Promise.allSettled(Array.from({length:Math.min(3,queue.length)},async()=>{
   while(next<queue.length){const c=queue[next++];let result,last;
    for(let attempt=0;attempt<3;attempt++)try{
     const encoded=await getBytes(SITE+`/native-desktop/chunks/${c.download.sha256}.bin`,c.download.size,{fetchImpl});if(encoded.length!==c.download.size||hash(encoded)!==c.download.sha256)throw Error('Update download verification failed.');
     result=c.encoding==='br'?brotliDecompressSync(encoded,{maxOutputLength:c.size}):encoded;if(result.length!==c.size||hash(result)!==c.sha256)throw Error('Update content verification failed.');last=null;break;
    }catch(e){last=e;}
    if(last)throw last;await saveChunk(c,result);summary.downloadedChunks++;summary.downloadedBytes+=c.download.size;status({type:'progress',message:'Downloading changed files…',received:summary.downloadedBytes,total});
   }
  }));
  const failed=downloads.find(r=>r.status==='rejected');if(failed)throw failed.reason;
  status({type:'progress',message:'Applying verified update…',received:total,total});
  for(const {f,source,destination} of reuse){const tmp=destination+'.'+randomUUID()+'.partial';try{await fs.link(source,tmp);}catch(e){if(e.code==='EEXIST'){await fs.unlink(tmp);await fs.link(source,tmp);}else await fs.copyFile(source,tmp);}await fs.rename(tmp,destination);}
  for(const f of pending){const name=path.join(target,f.path),tmp=name+'.'+randomUUID()+'.partial';const file=await fs.open(tmp,'wx',0o600),h=createHash('sha256');let size=0;
   try{for(const c of f.chunks){const bytes=await fs.readFile(cachePath(c));if(bytes.length!==c.size||hash(bytes)!==c.sha256)throw Error('Cached update verification failed.');await file.writeFile(bytes);h.update(bytes);size+=bytes.length;}await file.sync();}finally{await file.close();}
   if(size!==f.size||h.digest('hex')!==f.sha256)throw Error('Updated file verification failed.');await fs.rename(tmp,name);
  }
  for(const f of m.files)if(!await noLinks(target,f.path)||!await verifiedFile(path.join(target,f.path),f.size,f.sha256))throw Error('The completed update failed verification.');
  if(activate){
   await beforeActivate();if(await installedVersion(root)!==previous)throw Error('The installed version changed during this update.');
   const current=path.join(root,'current.ini'),backup=path.join(root,'current.previous.ini'),temp=path.join(root,'current.next.'+process.pid+'.ini');
   await fs.copyFile(current,backup);const handle=await fs.open(temp,'w',0o600);try{await handle.writeFile('[client]\r\nversion='+m.version+'\r\n');await handle.sync();}finally{await handle.close();}await fs.rename(temp,current);
  }
  return {...summary,activated:activate,target};
 }finally{await unlock();}
}
