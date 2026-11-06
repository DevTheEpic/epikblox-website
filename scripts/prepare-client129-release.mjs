// Prepare immutable downloads and migration feeds. No deployment occurs here.
import fs from 'node:fs/promises';import path from 'node:path';import{createHash}from'node:crypto';import{createRequire}from'node:module';
import{validateWindowsUpdateFeed}from'./windows-update-feed.mjs';import{validate}from'../native-desktop/updater/download.mjs';
import {packageFiles} from '../native-desktop/updater/package.mjs';import {execFileSync} from 'node:child_process';
const require=createRequire(import.meta.url),{hash}=require('blake3-wasm'),sha=b=>createHash('sha256').update(b).digest('hex');
const base=JSON.parse(await fs.readFile('release128-assets-manifest.json')),manifest={...base},changed=[],seen=new Set();
async function asset(key,bytes){if(seen.has(key))return;seen.add(key);if(typeof bytes==='string')bytes=Buffer.from(bytes);await fs.mkdir(path.dirname('stage129/assets'+key),{recursive:true});await fs.writeFile('stage129/assets'+key,bytes);manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};changed.push(key);}
await asset('/new/theme.js',await fs.readFile('epikblox-blank/public/new/theme.js'));
for(const key of ['/gameplay-72.js','/nameplate-2017.js','/chat-bubbles.js','/classic-menu.js','/core-ui-2017-port.js'])await asset(key,await fs.readFile('epikblox-blank/public'+key));
const packaged=await packageFiles('native-desktop/build/preview','0.3.5',asset);
await fs.writeFile('stage129/update-manifest.json',JSON.stringify(packaged.manifest,null,2));await fs.writeFile('stage129/update-feed.json',JSON.stringify(packaged.feed,null,2));
const updater=await fs.readFile('native-desktop/build/preview/updater.cjs','utf8'),pinned=JSON.stringify(packaged.feed);if(updater.includes(')PATCH120\"'))throw Error('Raw literal collision');
await fs.writeFile('native-desktop/src/patch-bootstrap120.h','#pragma once\nstatic const char* PATCH_UPDATER120=R\"PATCH120('+updater+')PATCH120\";\nstatic const char* PATCH_FEED120=R\"PATCH120('+pinned+')PATCH120\";\n');
const toolchain=process.env.EPIK_TOOLCHAIN||'/workspace/scratch/7f0fc0ed844b/native115-tools/toolchain';
execFileSync(toolchain+'/usr/bin/x86_64-w64-mingw32-g++-posix',['-std=c++17','-O2','-s','-static','-municode','-mwindows','-B'+toolchain+'/usr/bin/','native-desktop/src/patch-bootstrap.cpp','native-desktop/build/app.o','-o','native-desktop/build/EpikBlox-0.3.5-Update.exe','-lshell32','-lshlwapi','-lole32','-luuid','-luser32','-lgdi32'],{stdio:'inherit'});
const bootstrap=await fs.readFile('native-desktop/build/EpikBlox-0.3.5-Update.exe'),bootstrapSha=sha(bootstrap);
const installer=await fs.readFile('native-desktop/build/EpikBlox-0.3.5-Setup.exe'),digest=sha(installer),sha512=createHash('sha512').update(installer).digest('base64'),parts=[];
for(let at=0;at<installer.length;at+=24*1024*1024){const bytes=installer.subarray(at,at+24*1024*1024),key='/download/releases/'+digest+'/part-'+String(parts.length).padStart(3,'0')+'.bin';await asset(key,bytes);parts.push({path:key,size:bytes.length});}
const release={version:'1.290.11428',nativeVersion:'0.3.5',runtime:'webview2-webgl',sameWindowGameplay:true,size:installer.length,sha256:digest,sha512,parts};
await asset('/download/releases/'+digest+'/windows.json',JSON.stringify(release));await asset('/download/windows.json',JSON.stringify(release));
const feed=`version: 1.290.11428\nfiles:\n  - url: Epikblox.exe\n    sha512: ${sha512}\n    size: ${installer.length}\npath: Epikblox.exe\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\n`;
validateWindowsUpdateFeed(feed,{size:installer.length,sha512});await asset('/download/latest.yml',feed);
const native={channel:'native-cpp',version:'0.3.5',size:bootstrap.length,sha256:bootstrapSha,parts:[]};
for(let at=0;at<bootstrap.length;at+=8*1024*1024){const bytes=bootstrap.subarray(at,at+8*1024*1024),key=`/native-desktop/files/${bootstrapSha}/${String(native.parts.length).padStart(3,'0')}.bin`;await asset(key,bytes);native.parts.push({path:key,size:bytes.length,sha256:sha(bytes)});}validate(native);await asset('/native-desktop/latest.json',JSON.stringify(native));
await fs.writeFile('stage129/transition.json',JSON.stringify(native,null,2));
// Legacy clients require these two historical component names. engine.zip contains
// only the NSIS migration bridge; client.pck is a text marker, never a game pack.
const legacy={channel:'native-preview',version:'0.3.5',engine:'EpikBlox single-window migration',components:[]};
for(const name of ['engine.zip','client.pck']){const data=await fs.readFile('native-desktop/build/migration/'+name),digest=sha(data),component={name,size:data.length,sha256:digest,parts:[]};for(let at=0;at<data.length;at+=8*1024*1024){const bytes=data.subarray(at,at+8*1024*1024),key='/native-preview/files/'+digest+'-'+String(component.parts.length).padStart(3,'0')+'.bin';await asset(key,bytes);component.parts.push({path:key,size:bytes.length,sha256:sha(bytes)});}if(name==='engine.zip')component.unpacked_sha256=sha(await fs.readFile('native-desktop/build/EpikBloxMigration.exe'));legacy.components.push(component);}
await asset('/native-preview/latest.json',JSON.stringify(legacy));await asset('/native/latest.json',JSON.stringify(legacy));
await fs.writeFile('stage129/installer.json',JSON.stringify(release,null,2));await fs.writeFile('release129-assets-manifest.json',JSON.stringify(manifest));await fs.writeFile('release129-changed-assets.json',JSON.stringify(changed,null,2));
await fs.writeFile('stage129/rollout.json',JSON.stringify({published:false,cutoffEnabled:true,installerSha256:digest,downloadURL:'/download/Epikblox-'+digest+'.exe',baseAssets:Object.keys(base).length,changed,knownLimitations:['Windows execution and two real-client validation not performed','Windows WebView2 input/audio and authenticated multiplayer still need hands-on confirmation; Linux offline rendering is an approximation']},null,2));
console.log(JSON.stringify({installerSha256:digest,installerBytes:installer.length,transitionBytes:bootstrap.length,fileUpdateManifest:packaged.feed.manifest,baseAssets:Object.keys(base).length,changedAssets:changed.length,assets:Object.keys(manifest).length}));
