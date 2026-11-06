import fs from 'node:fs/promises';
import path from 'node:path';
import {SITE,getBytes} from './download.mjs';
import {validateFeed,loadRelease,applyFiles} from './files.mjs';
const send=value=>process.stdout.write(JSON.stringify(value)+'\n');
async function main(){try{
 if(!process.env.LOCALAPPDATA)throw Error('The Windows profile is unavailable.');
 const args=process.argv.slice(2);if(args.length&&!(args.length===2&&args[0]==='--pinned-feed'))throw Error('Invalid updater arguments.');
 send({type:'progress',message:'Checking for updates…',received:0,total:0});
 const feed=validateFeed(JSON.parse(args.length?await fs.readFile(args[1],'utf8'):(await getBytes(SITE+'/native-desktop/updates/latest.json',65536)).toString('utf8')));
 const manifest=await loadRelease(feed),root=path.join(process.env.LOCALAPPDATA,'EpikBloxClient'),result=await applyFiles(manifest,root,{status:send});
 send(result.current?{type:'current',version:result.version}:{type:'ready',version:result.version,updated:true,...result});
}catch(e){send({type:'error',message:e.message||'The update could not be applied. Your installed app is unchanged.'});process.exitCode=1;}}
main();
