// Bundle the exact immutable website release, never live account documents.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {hash} from 'blake3-wasm';
const root=path.dirname(fileURLToPath(import.meta.url));
const snapshot=JSON.parse(await fs.readFile(path.join(root,'ui-snapshot.json'),'utf8'));
const entries=Object.entries(snapshot.files);
async function removeStale(folder){let items;try{items=await fs.readdir(folder,{withFileTypes:true});}catch{return;}for(const item of items){const full=path.join(folder,item.name);if(item.isDirectory())await removeStale(full);else if(item.isFile()){const key='/'+path.relative(path.join(root,'ui'),full).split(path.sep).join('/');if(key!=='/manifest.json'&&!snapshot.files[key])await fs.unlink(full);}}}
await removeStale(path.join(root,'ui'));
let next=0,done=0;
function digest(bytes,name){return hash(bytes.toString('base64')+path.extname(name).slice(1)).toString('hex').slice(0,32);}
async function worker(){
 while(next<entries.length){
  const [name,item]=entries[next++];
  if(!name.startsWith('/')||name.split('/').some(p=>p==='..'||p==='.')||/[\\\0?#]/.test(name))throw Error('Invalid UI resource path');
  const destination=path.join(root,'ui',name);
  let bytes;try{bytes=await fs.readFile(destination);}catch{}
  if(!bytes||bytes.length!==item.size||digest(bytes,name)!==item.hash){
   for(let attempt=0;attempt<3;attempt++){
    try{
     const r=await fetch(snapshot.prefix+name,{signal:AbortSignal.timeout(45000)});
     if(!r.ok)throw Error('UI resource returned '+r.status+': '+name);
     bytes=Buffer.from(await r.arrayBuffer());
     if(bytes.length!==item.size||digest(bytes,name)!==item.hash)throw Error('UI resource checksum mismatch: '+name);
     break;
    }catch(error){if(attempt===2)throw error;await new Promise(resolve=>setTimeout(resolve,1000));}
   }
   await fs.mkdir(path.dirname(destination),{recursive:true});await fs.writeFile(destination,bytes);
  }
  if(++done%200===0)console.log(`Verified ${done}/${entries.length} bundled website resources`);
 }
}
await Promise.all(Array.from({length:12},worker));
await fs.writeFile(path.join(root,'ui','manifest.json'),JSON.stringify({version:snapshot.version,files:snapshot.files}));
console.log(`Bundled ${done} verified website resources for ${snapshot.version}.`);
