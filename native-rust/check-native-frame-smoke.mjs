import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureDriver} from './check-capture-driver.mjs';

export async function nativeFrameSmoke(binary,out,exercise,gameId='private-lab'){
    assert(['private-lab','crossroads'].includes(gameId),'Unknown offline smoke-test game');
    const windows=process.platform==='win32';
    const root=await mkdtemp(join(tmpdir(),'epik-native-frame-'));
    const cwd=join(root,'frames'),profile=join(root,'profile');
    await Promise.all([mkdir(cwd),mkdir(out,{recursive:true})]);
    const script=fileURLToPath(new URL(windows?'./check-studio-win32.py':'./check-studio-window.py',import.meta.url));
    const harness=captureDriver(out,script,windows?'python':'python3');
    const proc=spawn(resolve(binary),['--native-pages','--offline='+gameId,'--service=http://127.0.0.1:9','--data-dir='+profile],{cwd,stdio:['ignore','pipe','pipe']});
    let logs='';for(const stream of [proc.stdout,proc.stderr])stream.on('data',data=>logs=(logs+data).slice(-2048));
    const target='EpikBlox#'+proc.pid;
    const alive=()=>{if(proc.exitCode!==null||proc.signalCode!==null)throw Error(`Player exited ${proc.exitCode} ${proc.signalCode}: ${logs}`);};
    try{
        const first=await harness.frame({target,cwd,name:'actual-native',slow:windows,timeout:35000,alive});
        await writeFile(join(out,'native-f12.png'),first.bytes);
        if(windows)await assert.rejects(harness.ui('Wrong title#'+proc.pid,'key','F12',.15),/exit 11.*no matching visible window/);
        if(exercise)await exercise({harness,target,profile,root,cwd,out,alive,pid:proc.pid});
    }finally{
        if(proc.exitCode===null&&proc.signalCode===null){const done=once(proc,'exit');proc.kill();await done;}
        await rm(root,{recursive:true,force:true});
    }
}
