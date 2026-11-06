import fs from 'node:fs/promises';import path from 'node:path';import{createHash}from'node:crypto';import{brotliCompressSync,constants}from'node:zlib';import{CHUNK,CHANNEL,validateFiles,validateFeed}from'./files.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function packageFiles(directory,version,emit){
 const files=[];async function visit(dir,prefix=''){for(const item of(await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){if(item.name.startsWith('.'))continue;if(item.isSymbolicLink())throw Error('Unexpected link in release');const p=path.join(dir,item.name),relative=prefix+item.name;if(item.isDirectory())await visit(p,relative+'/');else if(item.isFile()){
  const bytes=await fs.readFile(p),chunks=[];for(let at=0;at<bytes.length;at+=CHUNK){const raw=bytes.subarray(at,at+CHUNK),compressed=brotliCompressSync(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:5}}),encoded=compressed.length+32<raw.length?compressed:raw;const c={sha256:sha(raw),size:raw.length,encoding:encoded===raw?'raw':'br',download:{sha256:sha(encoded),size:encoded.length}};chunks.push(c);await emit(`/native-desktop/chunks/${c.download.sha256}.bin`,encoded);}
  files.push({path:relative,size:bytes.length,sha256:sha(bytes),chunks});
 }}}
 await visit(directory);const manifest=validateFiles({format:CHANNEL,version,totalSize:files.reduce((n,f)=>n+f.size,0),files},version),bytes=Buffer.from(JSON.stringify(manifest)),digest=sha(bytes),manifestPath=`/native-desktop/manifests/${digest}.json`;await emit(manifestPath,bytes);
 const feed=validateFeed({channel:CHANNEL,version,manifest:{path:manifestPath,size:bytes.length,sha256:digest}});await emit('/native-desktop/updates/latest.json',Buffer.from(JSON.stringify(feed)));return{manifest,feed};
}
