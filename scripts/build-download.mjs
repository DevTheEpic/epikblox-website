// Package the Windows client as static assets and serve it as one streamed EXE.
// Each asset stays below Cloudflare's 25 MiB limit; no large binary enters git.
import {spawnSync} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {open,mkdir,readFile,writeFile,stat,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const run=(command,args)=>{
  const result=spawnSync(command,args,{cwd:root,stdio:'inherit',env:{...process.env,ELECTRON_SKIP_BINARY_DOWNLOAD:'1',CSC_IDENTITY_AUTO_DISCOVERY:'false'}});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error(command+' failed with exit '+result.status);
};
let exe=process.env.EPIKBLOX_WINDOWS_EXE;
if(!exe){
  run('npm',['ci','--prefix','desktop','--no-audit','--no-fund']);
  run(process.execPath,['desktop/build-engine.mjs']);
  run('npm',['run','dist:win','--prefix','desktop']);
  exe=join(root,'desktop/release-final/Epikblox.exe');
}
exe=resolve(exe);
const size=(await stat(exe)).size,hash=createHash('sha256');
for await(const bytes of createReadStream(exe))hash.update(bytes);
const sha256=hash.digest('hex'),chunkSize=24*1024*1024;
const directory=join(root,'dist/download/releases',sha256);
await rm(join(root,'dist/download/releases'),{recursive:true,force:true});
await mkdir(directory,{recursive:true});
const file=await open(exe,'r'),parts=[];
try{
  const magic=Buffer.alloc(2);await file.read(magic,0,2,0);
  if(magic.toString()!=='MZ'||size<1024*1024)throw Error('Windows download is not a valid packaged executable.');
  for(let offset=0,index=0;offset<size;offset+=chunkSize,index++){
    const bytes=Buffer.alloc(Math.min(chunkSize,size-offset));
    let read=0;while(read<bytes.length){const result=await file.read(bytes,read,bytes.length-read,offset+read);if(!result.bytesRead)throw Error('Incomplete executable');read+=result.bytesRead;}
    const name='part-'+String(index).padStart(3,'0')+'.bin';
    await writeFile(join(directory,name),bytes);
    parts.push({path:'/download/releases/'+sha256+'/'+name,size:bytes.length});
  }
}finally{await file.close();}
await writeFile(join(root,'dist/download/windows.json'),JSON.stringify({filename:'Epikblox.exe',size,sha256,parts}));
console.log('Windows download prepared:',size,'bytes, SHA-256',sha256);
