// Publish the verified ZIP without changing legacy installer update feeds.
import fs from'node:fs/promises';import path from'node:path';import{createHash}from'node:crypto';import{hash}from'blake3-wasm';
import{bundleDownloadPage}from'../src/bundle-download-page.js';
const root=process.cwd(),version=process.argv[2],files=path.resolve(process.argv[3]||'../files');if(!/^\d+\.\d+\.\d+$/.test(version||''))throw Error('Pass the native version and verified release directory.');
const stage=path.resolve('stage-bundle'+version.replaceAll('.','')),settings=JSON.parse(await fs.readFile('website-assets.json')),baseline=await fs.readFile(settings.baseline),sha=b=>createHash('sha256').update(b).digest('hex');
if(sha(baseline)!==settings.baselineSha256)throw Error('The current website baseline changed.');const manifest=JSON.parse(baseline),changed={},sources={};
await fs.mkdir(stage,{recursive:true});
async function asset(key,bytes){if(typeof bytes==='string')bytes=Buffer.from(bytes);const file=path.join(stage,'assets',key);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};changed[key]=manifest[key];sources[key]=file;}
const archive=await fs.readFile(path.join(files,'Epikblox.zip')),sums=await fs.readFile(path.join(files,'SHA256SUMS.txt'),'utf8'),digest=sha(archive);
if(!sums.split(/\r?\n/).some(line=>line.trim()===digest+'  Epikblox.zip')||archive.subarray(0,2).toString()!=='PK'||archive.length>512*1024*1024)throw Error('The verified Windows ZIP is invalid.');
const parts=[];for(let offset=0,i=0;offset<archive.length;offset+=16*1024*1024,i++){const bytes=archive.subarray(offset,Math.min(archive.length,offset+16*1024*1024)),key=`/download/bundles/${digest}/part-${String(i).padStart(3,'0')}.bin`;await asset(key,bytes);parts.push({path:key,size:bytes.length,sha256:sha(bytes)});}
const release={name:'Epikblox Windows',downloadFilename:'Epikblox Windows.zip',version,nativeVersion:version,filename:'Epikblox.zip',runtime:'native-rust-raylib',interface:'bundled-cef',size:archive.length,sha256:digest,parts};
await asset('/download/bundle.json',JSON.stringify(release));await asset('/download/Epikblox-SHA256SUMS.txt',digest+'  Epikblox Windows.zip\n');
const htmlFile='epikblox-blank/public/download/index.html';let html=await fs.readFile(htmlFile,'utf8');
html=bundleDownloadPage(html);
await fs.writeFile(htmlFile,html);await asset('/download/index.html',html);await asset('/download/bundle-download.js',await fs.readFile('epikblox-blank/public/download/bundle-download.js'));
for(const entry of [{path:'/download/index.html',source:htmlFile},{path:'/download/bundle-download.js',source:'epikblox-blank/public/download/bundle-download.js'}]){settings.overrides=settings.overrides.filter(e=>e.path!==entry.path);settings.overrides.push(entry);}
settings.config.run_worker_first=[...new Set([...settings.config.run_worker_first,'!/download/bundle.json','!/download/bundles/*','!/download/bundle-download.js','!/download/Epikblox-SHA256SUMS.txt'])];
settings.config._headers=settings.config._headers.replace(/\n?# Native ZIP downloads[\s\S]*?# End Native ZIP downloads\n?/g,'')+'\n# Native ZIP downloads\n/download/bundle.json\n  Cache-Control: no-store\n  Content-Type: application/json\n/download/bundle-download.js\n  Cache-Control: no-cache\n  Content-Type: text/javascript\n/download/bundles/*\n  Cache-Control: public, max-age=31536000, immutable\n# End Native ZIP downloads\n';
const name='release-bundle'+version.replaceAll('.','')+'-assets-manifest.json',raw=JSON.stringify(manifest);await fs.writeFile(name,raw);settings.baseline=name;settings.baselineSha256=sha(raw);await fs.writeFile('website-assets.json',JSON.stringify(settings,null,2)+'\n');await fs.writeFile(path.join(stage,'changed.json'),JSON.stringify({manifest:changed,sources}));await fs.writeFile(path.join(stage,'release.json'),JSON.stringify(release));
console.log(JSON.stringify({version,zipBytes:archive.length,sha256:digest,chunks:parts.length,stagedAssets:Object.keys(changed).length}));
