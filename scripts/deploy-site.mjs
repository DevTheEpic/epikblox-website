import {readFile,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {assetHash,validateManifest,deploymentConfig,forwardDeploymentOutput} from './site-assets.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const account=process.env.CLOUDFLARE_ACCOUNT_ID||'057c1f14212793ba84913052790dcf16';
const token=process.env.CLOUDFLARE_API_TOKEN;
if(!token)throw Error('CLOUDFLARE_API_TOKEN is required.');
const config=JSON.parse(await readFile(path.join(root,'wrangler.jsonc'),'utf8'));
const {manifest,sources}=JSON.parse(await readFile(path.join(root,'.site-build/assets.json'),'utf8'));validateManifest(manifest);
const assetConfig=JSON.parse(await readFile(path.join(root,'website-assets.json'),'utf8')).config;
const mimeTypes={js:'text/javascript',mjs:'text/javascript',cjs:'text/javascript',css:'text/css',html:'text/html',json:'application/json',map:'application/json',webmanifest:'application/manifest+json',txt:'text/plain',md:'text/markdown',xml:'application/xml',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',ico:'image/x-icon',wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg',mp4:'video/mp4',webm:'video/webm',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',wasm:'application/wasm',glb:'model/gltf-binary',gltf:'model/gltf+json',yml:'text/yaml',yaml:'text/yaml'};
const mimeFor=name=>mimeTypes[path.extname(name).slice(1).toLowerCase()]||'application/octet-stream';
async function api(endpoint,{body,auth=token,base64=false,raw=false}={}){
 const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${endpoint}${base64?'?base64=true':''}`,{method:'POST',headers:{Authorization:'Bearer '+auth,...(body instanceof FormData?{}:{'Content-Type':raw||'application/json'})},body:body instanceof FormData||raw?body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
 let result;try{result=await response.json();}catch{throw Error('Cloudflare returned HTTP '+response.status);}
 if(!response.ok||!result.success)throw Error('Cloudflare: '+(result.errors||[]).map(e=>e.message).join('; '));
 return result.result;
}
const session=await api(`/workers/scripts/${config.name}/assets-upload-session`,{body:{manifest}});
const needed=session.buckets||[],byHash=new Map(Object.entries(manifest).map(([name,item])=>[item.hash,name]));
const single=JSON.parse(Buffer.from(session.jwt.split('.')[1],'base64url').toString()).wrangler_single_asset_uploads===true;
const uploads=[];
for(const bucket of needed){
 const files=[];
 for(const digest of bucket){
  const name=byHash.get(digest),source=name&&sources[name];
  if(!source)throw Error('A preserved release asset is unavailable: '+(name||digest)+'. The live deployment was kept.');
  const bytes=await readFile(path.join(root,source));
  if(bytes.length!==manifest[name].size||assetHash(bytes,name)!==digest)throw Error('An asset changed after the build: '+name);
  files.push({digest,bytes,type:mimeFor(name)});
 }
 uploads.push(files);
}
let completion=session.jwt;
for(const files of uploads){
 if(single){for(const {digest,bytes,type}of files){const result=await api('/workers/assets/upload/'+digest,{body:bytes,auth:session.jwt,raw:type});completion=result.jwt||completion;}}
 else{
  const form=new FormData();for(const {digest,bytes,type}of files)form.append(digest,new Blob([bytes.toString('base64')],{type}),digest);
  const result=await api('/workers/assets/upload',{body:form,auth:session.jwt,base64:true});completion=result.jwt||completion;
 }
}
console.log(`Website assets verified: ${Object.keys(manifest).length} files.`);
const temporary=path.join(root,'.site-build/wrangler.json');
await writeFile(temporary,JSON.stringify(deploymentConfig(config,{root,assetJWT:completion,assetConfig})),{mode:0o600});
try{
 const cli=path.join(root,'node_modules/wrangler/bin/wrangler.js');
 const code=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[cli,'deploy','--config',temporary],{cwd:root,stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
  for(const [stream,destination]of [[child.stdout,process.stdout],[child.stderr,process.stderr]])forwardDeploymentOutput(stream,destination,[completion,session.jwt,token]);
  child.once('error',reject);child.once('close',resolve);
 });
 if(code!==0)throw Error('Worker deployment failed.');
}finally{await rm(temporary,{force:true});}
