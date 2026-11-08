// Starts the shared local Studio host. SQLite needs no database process.
// MongoDB mode starts and shuts down only its own local replica-set member.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdir,stat,lstat,readdir,readFile,writeFile,copyFile,rename,unlink} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const root=dirname(fileURLToPath(import.meta.url));
const arg=k=>process.argv.slice(2).find(a=>a.startsWith('--'+k+'='))?.slice(k.length+3);
const usage='node Start-Local-Studio.mjs --runtime="C:\\EpikBlox\\UserData\\Runtime\\EpikBlox.exe" [--storage=sqlite|mongo] [--mongod="path/to/mongod.exe"]';
if(process.argv.includes('--help')){console.log(usage);process.exit(0);}
const runtime=arg('runtime') && resolve(arg('runtime'));
if(!runtime || !(await stat(runtime).catch(()=>null))?.isFile()) throw Error('Point --runtime at the extracted native player runtime. '+usage);
const avatarFolder=arg('avatar-fixture'),outfit=arg('outfit');
const storage=arg('storage')||'sqlite';
if (!['sqlite','mongo'].includes(storage)) throw Error('Use --storage=sqlite or --storage=mongo.');
if(storage==='sqlite'){
  try{await import('node:sqlite');}catch{throw Error('SQLite mode requires Node.js 22.13+ or Node.js 24.');}
}
let MongoClient;
try{({MongoClient}=await import('mongodb'));}catch{throw Error('Install the two locked npm dependency sets in README.md before starting the kit.');}
const port=Number(arg('port')||43110),mongoPort=Number(arg('mongo-port')||43112);
if(!Number.isInteger(port)||!Number.isInteger(mongoPort)||port<1024||port>65534||mongoPort<1024||mongoPort>65535||[port,port+1].includes(mongoPort))throw Error('Use three different unprivileged TCP ports.');
const data=resolve(arg('data-dir')||join(root,storage==='mongo'?'LocalMongoData':'LocalData')), marker=join(data,'epikblox-local-kit.json');
const setName='epikStudioLocal',dbpath=join(data,'mongo'),sessions=join(data,'sessions'),diagnostics=join(data,'diagnostics');
await mkdir(data,{recursive:true});
const identity=JSON.stringify(storage==='mongo'?{format:1,storage,replicaSet:setName,port:mongoPort}:{format:1,storage,port});
const existing=await readdir(data);
if(existing.length===0)await writeFile(marker,identity,{flag:'wx',mode:0o600});
else if((await readFile(marker,'utf8').catch(()=>''))!==identity)throw Error('Choose an empty local data folder or this kit’s original data directory and ports. Existing files were left in place.');
for(const dir of (storage==='mongo'?[dbpath,sessions,diagnostics]:[sessions,diagnostics]))await mkdir(dir,{recursive:true});
const localhost='127.0.0.1';
async function available(port){
  const probe=createServer();try{await new Promise((yes,no)=>{probe.once('error',no);probe.listen(port,localhost,yes);});}
  catch{throw Error('Local port '+port+' is occupied. Close your earlier kit session or choose unused ports.');}
  finally{if(probe.listening)await new Promise(resolve=>probe.close(resolve));}
}
for(const p of (storage==='mongo'?[port,port+1,mongoPort]:[port,port+1]))await available(p);
const address=localhost+':'+mongoPort;
const directURI='mongodb://'+address+'/?directConnection=true';
const replicaURI='mongodb://'+address+'/epikblox_studio_local?replicaSet='+setName;
const mongoLog=join(data,'mongo.log');
if((await stat(mongoLog).catch(()=>null))?.size>4*1024*1024){
  await unlink(mongoLog+'.old').catch(()=>{});await rename(mongoLog,mongoLog+'.old');
}
let server,dbProcess,owned=false,stopping=false,copier;let copyRunning=false;
const sources=new Map();
async function preserveDiagnostics(){
  if(copyRunning)return;
  copyRunning=true;
  try{
    for(const session of await readdir(sessions,{withFileTypes:true})){
      if(!session.isDirectory()||!session.name.startsWith('epik'))continue;
      const parent=join(sessions,session.name);
      for(const profile of await readdir(parent,{withFileTypes:true}).catch(()=>[])){
        if(!profile.isDirectory())continue;
        const role=profile.name==='studio'?'Creator':profile.name==='peer'?'Player':profile.name.startsWith('guest-preview-')?'Guest':null;
        if(!role)continue;
        const folder=join(parent,profile.name,'Diagnostics');
        if(!(await lstat(folder).catch(()=>null))?.isDirectory())continue;
        for(const entry of await readdir(folder,{withFileTypes:true}).catch(()=>[])){
          if(!entry.isFile()||!/^(Studio|Player)-0[1-8](\.previous)?\.log$/.test(entry.name))continue;
          const source=join(folder,entry.name),meta=await lstat(source).catch(()=>null);
          if(!meta?.isFile()||meta.size>640*1024)continue;
          const target=join(diagnostics,role+'-'+entry.name),revision=source+' '+meta.mtimeMs+' '+meta.size;
          const before=sources.get(target);
          if(before && (before.rev===revision || meta.mtimeMs < before.time))continue;
          const previous=await lstat(target).catch(()=>null);
          if(previous&&!previous.isFile())continue;
          try{await copyFile(source,target);sources.set(target,{rev:revision,time:meta.mtimeMs});}catch{/* Stop may remove the temporary guest profile during the copy. */}
        }
      }
    }
  }finally{copyRunning=false;}
}
function stop(){stopping=true;if(server?.stdin?.writable)server.stdin.write('quit\n');}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
async function shutdownMongo(){
  if(!dbProcess || dbProcess.exitCode!==null || dbProcess.signalCode!==null)return;
  if(!owned){dbProcess.kill();return;} // This exact child failed during startup.
  const c=new MongoClient(directURI,{serverSelectionTimeoutMS:1600});
  try{
    await c.connect();const info=await c.db('admin').command({serverStatus:1});
    if(Number(info.pid)!==dbProcess.pid){console.error('Mongo process identity changed. No shutdown command sent.');return;}
    try{await c.db('admin').command({shutdown:1,timeoutSecs:10});}catch(e){if(!String(e.name).includes('Network'))console.error('Mongo shutdown:',e.name);}
  }catch(e){if(dbProcess.exitCode===null)console.error('Could not confirm Mongo process identity:',e.name);}
  finally{await c.close();}
}
try{
  if(storage==='mongo'){
  const args=['--dbpath',dbpath,'--port',String(mongoPort),'--bind_ip',localhost,'--replSet',setName,'--logpath',mongoLog,'--logappend','--wiredTigerCacheSizeGB','0.25'];
  if(process.platform!=='win32')args.push('--nounixsocket');
  dbProcess=spawn(arg('mongod')||'mongod',args,{stdio:['ignore','inherit','inherit']});
  await once(dbProcess,'spawn');
  const bootstrap=new MongoClient(directURI,{serverSelectionTimeoutMS:1000,connectTimeoutMS:1000});
  const deadline=Date.now()+40000;let ready=false;
  try{
    while(!ready && !stopping && Date.now()<deadline){
      if(dbProcess.exitCode!==null||dbProcess.signalCode)throw Error('The private mongod process stopped. Check the selected data directory’s mongo.log and CPU compatibility.');
      try{
        await bootstrap.connect();const a=bootstrap.db('admin');
        const info=await a.command({serverStatus:1});if(Number(info.pid)!==dbProcess.pid)throw Error('Another process owns the Mongo port.');
        owned=true;const hello=await a.command({hello:1});
        if(!hello.setName){
          try{await a.command({replSetInitiate:{_id:setName,members:[{_id:0,host:address}]}});}catch(e){if(e.codeName!=='AlreadyInitialized')throw e;}
        }else if(hello.setName!==setName){throw Error('Unexpected replica set name.');}
        else if(hello.isWritablePrimary)ready=true;
      }catch(e){if(!String(e.name).includes('ServerSelection')&&!String(e.name).includes('Network'))throw e;}
      if(!ready)await delay(250);
    }
    if(!ready)throw Error('Local MongoDB did not become a writable primary. Check '+mongoLog);
  }finally{await bootstrap.close();}
  }
  const sqlite=join(data,'places.sqlite');
  console.log('Local games stay in '+(storage==='mongo'?dbpath:sqlite));
  console.log('Copies of native diagnostic logs go to '+diagnostics);
  const tmpEnv={...process.env,TMPDIR:sessions,TEMP:sessions,TMP:sessions};
  server=spawn(process.execPath,[join(root,'studio/local-server.mjs'),storage==='mongo'?'--mongo='+replicaURI:'--sqlite='+sqlite,'--port='+port,'--runtime='+runtime,...(avatarFolder?['--avatar-fixture='+resolve(avatarFolder)]:[]),...(outfit?['--outfit='+outfit]:[])],{cwd:root,env:tmpEnv,stdio:['pipe','inherit','inherit']});
  copier=setInterval(()=>preserveDiagnostics().catch(()=>{}),500);
  process.stdin.pipe(server.stdin);server.stdin.on('error',()=>{});
  const [code]=await once(server,'exit');
  if(code)throw Error('Local Studio host exited with code '+code);
} catch(error) {
  console.error(error.code==='ENOENT'?'mongod was not found. Install MongoDB Community Server and supply --mongod with its executable path.':error.message);
  process.exitCode=1;
} finally {
  if(copier)clearInterval(copier);
  process.stdin.pause();process.stdin.unref?.();
  await preserveDiagnostics().catch(()=>{});
  await shutdownMongo();
}
