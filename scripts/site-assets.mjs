import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {hash} from 'blake3-wasm';

export const assetHash=(bytes,name)=>hash(bytes.toString('base64')+path.extname(name).slice(1)).toString('hex').slice(0,32);
export function validAssetPath(name){
 return typeof name==='string'&&name.startsWith('/')&&!/[\\\0?#]/.test(name)&&!name.split('/').some(part=>part==='.'||part==='..')&&!name.includes('//');
}
export function validateManifest(manifest){
 if(!manifest||Array.isArray(manifest)||typeof manifest!=='object'||!Object.keys(manifest).length)throw Error('The website asset manifest is empty.');
 for(const [name,item]of Object.entries(manifest))if(!validAssetPath(name)||!item||!/^[a-f0-9]{32}$/.test(item.hash)||!Number.isSafeInteger(item.size)||item.size<0)throw Error('Invalid website asset: '+name);
 return manifest;
}
export async function prepareSiteAssets(root){
 const settings=JSON.parse(await readFile(path.join(root,'website-assets.json'),'utf8'));
 const baselineBytes=await readFile(path.join(root,settings.baseline));
 if(createHash('sha256').update(baselineBytes).digest('hex')!==settings.baselineSha256)throw Error('The release asset baseline changed.');
 const manifest=structuredClone(validateManifest(JSON.parse(baselineBytes))),sources={};
 const output=path.join(root,'.site-build');
 await rm(output,{recursive:true,force:true});await mkdir(output,{recursive:true});
 for(const entry of settings.overrides){
  if(!validAssetPath(entry.path)||sources[entry.path])throw Error('Invalid or repeated asset override: '+entry.path);
  const source=path.resolve(root,entry.source),relative=path.relative(root,source);
  if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('Asset source is outside the project.');
  let file=source;
  if(entry.helpGuide){
   const {renderHelpGuide}=await import('./build-help.mjs');
   file=path.join(output,'pages',entry.path.slice(1));
   await mkdir(path.dirname(file),{recursive:true});
   await writeFile(file,renderHelpGuide(await readFile(source,'utf8'),entry.helpGuide));
  }else if(entry.bundle){
   const {build}=await import('esbuild');
   file=path.join(output,'browser',entry.path.slice(1));
   await build({entryPoints:[source],outfile:file,platform:'browser',format:'iife',target:'es2020',bundle:true,minify:true,logLevel:'silent'});
  }
  const bytes=await readFile(file);
  manifest[entry.path]={hash:assetHash(bytes,entry.path),size:bytes.length};
  sources[entry.path]=path.relative(root,file).split(path.sep).join('/');
 }
 validateManifest(manifest);
 await writeFile(path.join(output,'assets.json'),JSON.stringify({manifest,sources}));
 return {manifest,sources};
}
export function deploymentConfig(config,{root,assetJWT,assetConfig}){
 if(!assetJWT)throw Error('Cloudflare did not complete the asset upload.');
 const result=structuredClone(config);delete result.assets;
 result.main=path.resolve(root,config.main);
 result.unsafe={...result.unsafe,bindings:[...(result.unsafe?.bindings||[]),{name:'ASSETS',type:'assets'}],metadata:{...result.unsafe?.metadata,assets:{jwt:assetJWT,config:assetConfig}}};
 return result;
}
export function forwardDeploymentOutput(stream,destination,secrets){
 let pending='';
 const write=line=>{for(const secret of secrets)if(secret)line=line.replaceAll(secret,'[redacted]');destination.write(line);};
 stream.setEncoding('utf8');
 stream.on('data',chunk=>{pending+=chunk;let end;while((end=pending.indexOf('\n'))>=0){write(pending.slice(0,end+1));pending=pending.slice(end+1);}});
 stream.on('end',()=>{if(pending)write(pending);pending='';});
}
