import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
export const SITE='https://epikblox-website.justusguy421.workers.dev';
export const VERSION='0.3.3';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function newer(a,b){
 const parse=s=>typeof s==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(s)?s.split('.').map(Number):null;
 const x=parse(a),y=parse(b);if(!x||!y)return false;
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;
}
export function validate(m){
 if(!m||m.channel!=='native-cpp'||!newer(m.version,'0.0.0')||!/^[a-f0-9]{64}$/.test(m.sha256)||!Number.isSafeInteger(m.size)||m.size<1||m.size>256*1024*1024||!Array.isArray(m.parts)||!m.parts.length||m.parts.length>32)throw Error('Invalid update manifest.');
 let size=0;for(let i=0;i<m.parts.length;i++){const p=m.parts[i];if(!p||p.path!==`/native-desktop/files/${m.sha256}/${String(i).padStart(3,'0')}.bin`||!/^[a-f0-9]{64}$/.test(p.sha256)||!Number.isSafeInteger(p.size)||p.size<1||p.size>8*1024*1024)throw Error('Invalid update download.');size+=p.size;}
 if(size!==m.size)throw Error('Invalid update length.');return m;
}
export async function getBytes(url,limit,{fetchImpl=fetch}={}){
 const response=await fetchImpl(url,{redirect:'error',cache:'no-store',headers:{'User-Agent':'EpikbloxNativeUpdater/'+VERSION,'Accept-Encoding':'identity'},signal:AbortSignal.timeout(120000)});
 if(!response.ok||!response.body)throw Error('The update service could not be reached. Retry when connected.');
 const blocks=[];let size=0;for await(const block of response.body){size+=block.length;if(size>limit)throw Error('Update response is too large.');blocks.push(block);}return Buffer.concat(blocks,size);
}
export async function download(m,cache,{fetchImpl=fetch,status=()=>{}}={}){
 validate(m);await fs.mkdir(cache,{recursive:true});const output=path.join(cache,m.sha256+'.exe'),partial=output+'.partial';
 try{const old=await fs.readFile(output);if(old.length===m.size&&sha(old)===m.sha256)return output;}catch{}
 let received=0;const files=[];
 for(const part of m.parts){const file=path.join(cache,part.sha256+'.chunk');let bytes;
  try{bytes=await fs.readFile(file);if(bytes.length!==part.size||sha(bytes)!==part.sha256)bytes=null;}catch{}
  if(!bytes){let last;for(let attempt=0;attempt<3;attempt++){try{bytes=await getBytes(SITE+part.path,part.size,{fetchImpl});if(bytes.length!==part.size||sha(bytes)!==part.sha256)throw Error('Update verification failed.');last=null;break;}catch(e){last=e;}}
   if(last)throw last;await fs.writeFile(file+'.partial',bytes,{mode:0o600});await fs.rename(file+'.partial',file);
  }
  files.push(file);received+=part.size;status({type:'progress',received,total:m.size,message:'Downloading EpikBlox '+m.version+'…'});
 }
 const hash=createHash('sha256'),file=await fs.open(partial,'w',0o600);let length=0;
 try{for(const name of files){const bytes=await fs.readFile(name);hash.update(bytes);length+=bytes.length;await file.writeFile(bytes);}await file.sync();}finally{await file.close();}
 if(length!==m.size||hash.digest('hex')!==m.sha256){await fs.rm(partial,{force:true});throw Error('Update verification failed. Your installed app is unchanged.');}
 await fs.rename(partial,output);return output;
}
