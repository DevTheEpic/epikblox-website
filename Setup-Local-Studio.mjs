// Double-click entry point. Native paths stay argv values, never shell command text.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {access,readFile,readdir,realpath,stat,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {fileURLToPath} from 'node:url';

const root=dirname(fileURLToPath(import.meta.url));
const win=process.platform==='win32',exe=win?'EpikBlox.exe':'EpikBlox';
const native=(location)=>win?join(location,'UserData','Runtime',exe):join(location,'runtime',exe);
const isFile=async p=>(await stat(p).catch(()=>null))?.isFile();
const args=process.argv.slice(2);

async function runtimeAt(raw){
  // Explorer "Copy as path" and drag-and-drop both add quotes around paths with spaces.
  const input=raw.trim().replace(/^"(.*)"$/,'$1');
  if(!input)return;
  const candidate=resolve(input);
  if(await isFile(native(candidate)))return native(candidate);
  // Dropping the top-level bootstrap EXE is also common. Use the real engine next to it.
  if(basename(candidate).toLowerCase()===exe.toLowerCase() && await isFile(native(dirname(candidate))))return native(dirname(candidate));
  if(basename(candidate).toLowerCase()===exe.toLowerCase() && await isFile(candidate))return candidate;
}

async function neighboringRuntime(){
  const candidates=new Set();
  const parent=dirname(root);
  // Check this kit, its extraction parent, and adjacent EpikBlox download directories.
  for(const folder of [root,parent,...(basename(parent).toLowerCase().includes('epikblox-local-studio')?[dirname(parent)]:[])]){
    if(await isFile(native(folder)))candidates.add(await realpath(native(folder)));
    const entries=await readdir(folder,{withFileTypes:true}).catch(()=>[]);
    for(const entry of entries.filter(e=>e.isDirectory()&&/^epikblox/i.test(e.name)).slice(0,100)){
      const p=native(join(folder,entry.name));
      if(await isFile(p))candidates.add(await realpath(p));
    }
  }
  return candidates.size===1?[...candidates][0]:null;
}

async function installOnce(){
  const locations=[root,join(root,'multiplayer-server')];
  const marker=join(root,'node_modules','.epikblox-local-kit-deps');
  const identity=createHash('sha256');
  let complete=true;
  for(const folder of locations){
    identity.update(await readFile(join(folder,'package-lock.json')));
    const {dependencies}=JSON.parse(await readFile(join(folder,'package.json'),'utf8'));
    for(const dep of Object.keys(dependencies)){
      if(!await isFile(join(folder,'node_modules',dep,'package.json')))complete=false;
    }
  }
  const key=identity.digest('hex');
  if(complete && (await readFile(marker,'utf8').catch(()=>''))===key)return;
  console.log('Installing the locked local-host npm packages. First setup needs internet access.');
  const npmArgs=['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'];
  // An official Windows Node install places npm beside node.exe. Arguments and cwd remain separate
  // even when the kit or Node location contains spaces or shell metacharacters.
  const npmCli=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
  if(win)await access(npmCli).catch(()=>{throw Error('Install the official Node.js LTS Windows package with npm, then open this launcher again.');});
  for(const folder of locations){
    const child=spawn(win?process.execPath:'npm',win?[npmCli,...npmArgs]:npmArgs,{cwd:folder,stdio:'inherit'});
    const [code]=await once(child,'exit');
    if(code!==0)throw Error('npm install failed. Check your network and reopen the launcher to retry.');
  }
  await writeFile(marker,key);
}

async function setup(){
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(major<22 || (major===22 && minor<13))throw Error('Install Node.js 22.13 or later, including npm. Node.js 24 LTS also works.');
  if(args.includes('--help')){
    console.log('Open Start-Local-Studio.cmd, or run it with --runtime="C:\\EpikBlox\\UserData\\Runtime\\EpikBlox.exe".');
    return;
  }
  const replay=args.includes('--diagnose-avatar');
  let fixture=args.find(a=>a.startsWith('--avatar-fixture='))?.slice('--avatar-fixture='.length);
  if(replay && !fixture){
    const input=createInterface({input:process.stdin,output:process.stdout});
    try{
      fixture=(await input.question('Paste the extracted EpikBlox-Avatar-Test-Inputs folder containing manifest.json, then press Enter: ')).trim().replace(/^"(.*)"$/,'$1');
    }finally{input.close();}
    if(!fixture)throw Error('Extract EpikBlox-Avatar-Test-Inputs.zip into a folder and open Diagnose-Avatar.cmd again.');
  }
  const supplied=args.find(a=>a.startsWith('--runtime=')) || args.find(a=>!a.startsWith('--'));
  let runtime=supplied?await runtimeAt(supplied.replace(/^--runtime=/,'')):await neighboringRuntime();
  if(!runtime && supplied)throw Error('The supplied runtime path is missing. Point the launcher at the extracted EpikBlox folder or its native executable.');
  if(!runtime){
    const input=createInterface({input:process.stdin,output:process.stdout});
    try{
      while(!runtime){
        const response=await input.question('Paste or drop your extracted EpikBlox folder or runtime executable here, then press Enter: ');
        runtime=await runtimeAt(response);
        if(!runtime)console.log('Could not find '+exe+'. Look in the extracted desktop app under UserData/Runtime.');
      }
    }finally{input.close();}
  }
  console.log('Using native runtime '+runtime);
  await installOnce();
  process.argv=[process.execPath,join(root,'Start-Local-Studio.mjs'),'--runtime='+runtime,...args.filter(a=>a!==supplied && a!=='--diagnose-avatar' && !a.startsWith('--avatar-fixture=')),...(fixture?['--avatar-fixture='+resolve(fixture)]:[])];
  await import('./Start-Local-Studio.mjs');
}
try{await setup();}catch(e){console.error(e.message);process.exitCode=1;}
