import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import {createRequire}from'node:module';
import{validateWindowsUpdateFeed}from'./windows-update-feed.mjs';import{gameplayAssets112,enginePaths}from'../src/client-only111.js';
const require=createRequire(import.meta.url),{hash}=require('blake3-wasm'),out='stage112/assets',base=JSON.parse(await fs.readFile('release109-assets-manifest.json'));
if(Object.keys(base).length!==1253)throw Error('Incomplete production manifest');
const installer=await fs.readFile('desktop/release-ship112/Epikblox.exe'),sha256=createHash('sha256').update(installer).digest('hex'),sha512=createHash('sha512').update(installer).digest('base64');
const feed=await fs.readFile('desktop/release-ship112/latest.yml','utf8'),{version}=validateWindowsUpdateFeed(feed,{size:installer.length,sha512});if(version!=='1.290.11417')throw Error('Wrong version');
let manifest={...base},added=[];
async function asset(key,data){if(typeof data==='string')data=Buffer.from(data);await fs.mkdir(path.dirname(out+key),{recursive:true});await fs.writeFile(out+key,data);manifest[key]={hash:hash(data.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:data.length};added.push(key);}
const parts=[];for(let start=0;start<installer.length;start+=24*1024*1024){const data=installer.subarray(start,start+24*1024*1024),key='/download/releases/'+sha256+'/part-'+String(parts.length).padStart(3,'0')+'.bin';await asset(key,data);parts.push({path:key,size:data.length});}
const win={version,size:installer.length,sha256,sha512,parts};await asset('/download/windows.json',JSON.stringify(win));await asset('/download/releases/'+sha256+'/windows.json',JSON.stringify(win));await asset('/download/latest.yml',feed);
await fs.writeFile('release112-installer-assets-manifest.json',JSON.stringify(manifest));
await fs.writeFile('stage112/installer.json',JSON.stringify(win,null,2));
const removed=[];for(const key of Object.keys(manifest))if(gameplayAssets112.has(key)||enginePaths.test(key)){delete manifest[key];removed.push(key);}
await asset('/app-launch111.js',await fs.readFile('web111/launch.js'));await asset('/server-join.js',await fs.readFile('web111/server-join.js'));
await fs.writeFile('release112-assets-manifest.json',JSON.stringify(manifest));await fs.writeFile('release112-removed-assets.json',JSON.stringify(removed,null,2));await fs.writeFile('release112-changed-assets.json',JSON.stringify(added,null,2));
console.log(JSON.stringify({version,size:installer.length,sha256,installerManifest:Object.keys(base).length+parts.length+1,websiteManifest:Object.keys(manifest).length,removed:removed.length,changed:added.length}));
