import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import {hash} from 'blake3-wasm';
const root=process.cwd(),out=path.join(root,'client/runtime-snapshot'),origin='https://epikblox-website.justusguy421.workers.dev';
const manifest=JSON.parse(await fs.readFile('release109-assets-manifest.json'));
const roots=[path.join(root,'dist'),path.join(root,'epikblox-blank/public'),'/workspace/scratch/7f0fc0ed844b/client-source111/recovered/Epikblox/dist','/workspace/scratch/7f0fc0ed844b/client-source111/recovered/Epikblox/epikblox-blank/public'];
await fs.mkdir(out,{recursive:true});
const files={},failed=[],transformed=[],counts={cache:0,network:0};
const entries=Object.entries(manifest).filter(([p])=>!p.startsWith('/download/')&&!/\.(exe|apk|bin|blockmap)$/i.test(p));
const type=p=>({'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.html':'text/html; charset=utf-8','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.glb':'model/gltf-binary','.ico':'image/x-icon','.ttf':'font/ttf','.woff2':'font/woff2'}[path.extname(p)]||'application/octet-stream');
async function one([key,entry]){
 let bytes,source;
 if(key==='/game.js'){bytes=await fs.readFile('qa/terrain106/game106-live.js');source='verified release110 transformed runtime';if(createHash('sha256').update(bytes).digest('hex')!=='f5165d20f500885a81b7ee57de767e1759ff44f9a12a3c2a158fb2823c24ad66')throw Error('Runtime mismatch');}
 else for(const base of roots){try{const candidate=await fs.readFile(path.join(base,decodeURIComponent(key)));if(candidate.length===entry.size&&hash(candidate.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32)===entry.hash){bytes=candidate;source='verified released asset';counts.cache++;break;}}catch{}}
 if(!bytes){try{const response=await fetch(origin+key,{signal:AbortSignal.timeout(25000)});if(!response.ok)throw Error('HTTP '+response.status);bytes=Buffer.from(await response.arrayBuffer());if(bytes.length!==entry.size||hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32)!==entry.hash){if(!key.endsWith('.html')&&!['/avatar-preview.js','/pages/character.js'].includes(key))throw Error('Released asset hash differs');transformed.push(key);source='current Worker response';}else source='verified released asset';counts.network++;}catch(e){failed.push({key,error:e.message});return;}}
 const target=path.join(out,decodeURIComponent(key));await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);files[decodeURIComponent(key)]={size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),type:type(key),source};
}
let index=0;await Promise.all(Array.from({length:6},async()=>{while(index<entries.length){const next=index++;await one(entries[next]);if((next+1)%200===0)console.log('Processed',next+1,'/',entries.length);}}));
await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify({engineVersion:'release110-snapshot',files},null,2));await fs.writeFile('stage112/snapshot-result.json',JSON.stringify({counts,failed,transformed,files:Object.keys(files).length},null,2));console.log({counts,failed,transformed,files:Object.keys(files).length});if(failed.length)process.exitCode=1;
