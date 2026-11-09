// Prepare immutable desktop download chunks and the desktop updater feed.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {assetHash,prepareSiteAssets} from './site-assets.mjs';
const [zipPath,buildText,version]=process.argv.slice(2),build=Number(buildText),root=process.cwd();
if(!zipPath||path.basename(zipPath)!=='Epikblox64.zip'||!Number.isSafeInteger(build)||build<=0||!/^\d+\.\d+\.\d+$/.test(version||''))throw Error('Expected Epikblox64.zip, a build number, and a version.');
const settingsPath=path.join(root,'website-assets.json'),settings=JSON.parse(await readFile(settingsPath));
const baseBytes=await readFile(path.join(root,settings.baseline)),sha=b=>createHash('sha256').update(b).digest('hex');
if(sha(baseBytes)!==settings.baselineSha256)throw Error('The website baseline changed.');
const baseline=JSON.parse(baseBytes),zip=await readFile(zipPath),digest=sha(zip);
if(zip.subarray(0,2).toString()!=='PK'||zip.length>512*1024*1024)throw Error('Invalid Windows ZIP.');
const stage=path.join(root,'.epikblox64-stage'),releaseDir=path.join(root,'epikblox-blank/public/download');
await mkdir(stage,{recursive:true});await mkdir(releaseDir,{recursive:true});
const chunks=[],newSources={};
for(let pos=0;pos<zip.length;pos+=16*1024*1024){
 const bytes=zip.subarray(pos,Math.min(zip.length,pos+16*1024*1024)),name='part-'+String(chunks.length).padStart(3,'0')+'.bin';
 const url='/download/bundles/'+digest+'/'+name,file=path.join(stage,name);await writeFile(file,bytes);
 chunks.push({path:url,size:bytes.length,sha256:sha(bytes)});
 baseline[url]={hash:assetHash(bytes,url),size:bytes.length};newSources[url]=path.relative(root,file).split(path.sep).join('/');
}
const metadata={name:'EPIKBLOX Windows',filename:'Epikblox64.zip',downloadFilename:'Epikblox64.zip',windowsBuild:build,version,nativeVersion:version,runtime:'epikblox-classic',interface:'bundled-cef',size:zip.length,sha256:digest,parts:chunks};
const small={'/download/bundle.json':Buffer.from(JSON.stringify(metadata)),'/download/Epikblox-SHA256SUMS.txt':Buffer.from(digest+'  Epikblox64.zip\n')};
for(const [url,bytes] of Object.entries(small)){
 const file='epikblox-blank/public'+url;await writeFile(path.join(root,file),bytes);
 baseline[url]={hash:assetHash(bytes,url),size:bytes.length};
 if(!settings.overrides.some(entry=>entry.path===url))settings.overrides.push({path:url,source:file});
}
const baselineName='release-epikblox64-assets-manifest.json',baselineData=Buffer.from(JSON.stringify(baseline));
await writeFile(path.join(root,baselineName),baselineData);
settings.baseline=baselineName;settings.baselineSha256=sha(baselineData);
await writeFile(settingsPath,JSON.stringify(settings,null,2)+'\n');
const prepared=await prepareSiteAssets(root);Object.assign(prepared.sources,newSources);
await writeFile(path.join(root,'.site-build/assets.json'),JSON.stringify(prepared));
console.log('Ready to deploy Epikblox64.zip',metadata.sha256,metadata.size,'bytes in',chunks.length,'verified chunks');
