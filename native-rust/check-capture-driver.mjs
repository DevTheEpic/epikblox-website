// Integration fixture only. Record the Win32 input path separately from the game's frame evidence.
import {execFile} from 'node:child_process';
import {lstat,readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import {basename,join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import sharp from 'sharp';

const execute=promisify(execFile);
const pngName=/^screenshot\d+\.png$/;
const maxFile=32*1024*1024;
const tail=value=>String(value??'').slice(-2048);

export function captureDriver(output,script,interpreter,windows=process.platform==='win32') {
    const journal=[];
    const journalPath=join(output,'capture-driver.json');
    async function record(entry){
        journal.push({utc:new Date().toISOString(),...entry});
        if(journal.length>48)journal.shift();
        await writeFile(journalPath,JSON.stringify(journal,null,2));
    }
    async function ui(target,...args){
        const action=args[0];
        const report={category:'input_driver',target,action};
        try {
            const result=await execute(interpreter,[script,target,...args.map(String)],{timeout:action==='screenshot-key'&&Number(args[2])>1?20000:8000,maxBuffer:65536});
            Object.assign(report,{exitStatus:0,stderr:tail(result.stderr),stderrBytes:Buffer.byteLength(result.stderr),stdout:tail(result.stdout)});
            await record(report);
            if(windows){
                try {
                    const observation=JSON.parse(result.stdout.trim().split('\n').at(-1));
                    const pid=Number(target.split('#').at(-1));
                    if(observation.actualPid!==pid || !observation.hwnd || observation.action!==action)throw Error('Unexpected window identity or action');
                    if(action==='screenshot-key' && (observation.WM_KEYDOWN!=='wndproc_returned'||observation.WM_KEYUP!=='queued'||!observation.focusedHwnd||observation.focusedHwnd!==observation.hwnd))throw Error('Unconfirmed screenshot trigger or focus');
                    return observation;
                }
                catch(error){throw Error('Invalid Win32 delivery report: '+error.message);}
            }
            return {};
        }catch(error){
            Object.assign(report,{exitStatus:Number.isInteger(error.code)?error.code:(report.exitStatus??null),signal:error.signal??null,
                stderr:tail(error.stderr??report.stderr),stderrBytes:Buffer.byteLength(error.stderr??report.stderr??''),stdout:tail(error.stdout??report.stdout),error:tail(error.message)});
            await record(report);
            const failure=Error(`Input driver failed (${action}, ${target}, exit ${report.exitStatus}, signal ${report.signal}): ${report.stderr || report.error}`);
            failure.driver=report;throw failure;
        }
    }
    async function frame({target,cwd,name,timeout=35000,hold=.15,slow=false,alive=()=>{}}){
        const directory=await realpath(cwd);
        const observed=new Set(await readdir(directory));
        const started=Date.now(),deadline=started+timeout;
        let next=0,last='No fresh screenshot file',trigger=null,partial=null;
        try {
            while(Date.now()<deadline){
                try{alive();}catch(error){error.gameProcess=true;throw error;}
                if(Date.now()>=next&&!trigger?.file){
                    try {
                        trigger=windows?await ui(target,'screenshot-key',directory,slow?6:hold):await ui(target,'key','F12',hold);
                    }catch(error){
                        // A newly spawned, verified process can take time to create its native window.
                        const starting=windows?error.driver?.exitStatus===11:/has no visible X window/.test(error.driver?.stderr??'');
                        if(!starting)throw error;
                        last=error.message;
                    }
                    next=Date.now()+(slow?6000:750);
                }
                let names=(await readdir(directory)).filter(n=>pngName.test(n)&&!observed.has(n));
                if(windows && !trigger?.WM_KEYDOWN)names=[];
                if(windows && trigger?.file)names=names.filter(n=>n===trigger.file);
                for(const n of names){
                    const path=join(directory,n);partial=path;
                    try {
                        const info=await lstat(path);
                        if(!info.isFile() || info.isSymbolicLink() || info.size>maxFile)throw Error('Unexpected screenshot file type or size');
                        const bytes=await readFile(path);
                        const image=sharp(bytes,{failOn:'truncated',limitInputPixels:40_000_000});
                        if((await image.metadata()).format!=='png')throw Error('Screenshot is not a PNG');
                        await image.raw().toBuffer();
                        await record({category:'fresh_f12_file',source:'raylib_screenshot_not_presentation_proof',target,name,directory,file:n,bytes:bytes.length,elapsedMs:Date.now()-started,trigger});
                        return {bytes,path};
                    }catch(error){last=`${n}: ${tail(error.message)}`;}
                }
                await delay(100);
            }
            throw Error(`No complete fresh framebuffer for ${name} in ${directory}. ${last}`);
        }catch(error){
            const category=error.driver?'input_driver_failure':error.gameProcess?'target_process_exit':'framebuffer_capture_failure';
            await record({category,target,name,directory,trigger,elapsedMs:Date.now()-started,partial:partial&&basename(partial),reason:tail(error.message)});
            if(partial){const stat=await lstat(partial).catch(()=>null);if(stat?.isFile()&&stat.size<=2*1024*1024)await writeFile(join(output,'last-incomplete-frame.bin'),await readFile(partial));}
            throw Error(`${category}: ${error.message} (see ${resolve(journalPath)})`,{cause:error});
        }
    }
    return {ui,frame};
}
