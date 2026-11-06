import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import {createRequire}from'node:module';
import{validateWindowsUpdateFeed}from'./windows-update-feed.mjs';
const require=createRequire(import.meta.url),{hash}=require('blake3-wasm'),out='stage113/assets',base=JSON.parse(await fs.readFile('release112-assets-manifest.json'));
if(Object.keys(base).length!==1163)throw Error('Incomplete production manifest');
const installer=await fs.readFile('desktop/release-ship113/Epikblox.exe'),sha256=createHash('sha256').update(installer).digest('hex'),sha512=createHash('sha512').update(installer).digest('base64');
const feed=await fs.readFile('desktop/release-ship113/latest.yml','utf8'),{version}=validateWindowsUpdateFeed(feed,{size:installer.length,sha512});if(version!=='1.290.11418')throw Error('Wrong version');
let manifest={...base},added=[];
async function asset(key,data){if(typeof data==='string')data=Buffer.from(data);await fs.mkdir(path.dirname(out+key),{recursive:true});await fs.writeFile(out+key,data);manifest[key]={hash:hash(data.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:data.length};added.push(key);}
const parts=[];for(let start=0;start<installer.length;start+=24*1024*1024){const data=installer.subarray(start,start+24*1024*1024),key='/download/releases/'+sha256+'/part-'+String(parts.length).padStart(3,'0')+'.bin';await asset(key,data);parts.push({path:key,size:data.length});}
const win={version,size:installer.length,sha256,sha512,parts};await asset('/download/windows.json',JSON.stringify(win));await asset('/download/releases/'+sha256+'/windows.json',JSON.stringify(win));await asset('/download/latest.yml',feed);
await fs.writeFile('stage113/installer.json',JSON.stringify(win,null,2));
await fs.writeFile('release113-assets-manifest.json',JSON.stringify(manifest));
await fs.writeFile('release113-changed-assets.json',JSON.stringify(added,null,2));
console.log(JSON.stringify({version,size:installer.length,sha256,manifest:Object.keys(manifest).length,changed:added.length}));
