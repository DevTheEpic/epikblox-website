import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {dirname} from 'node:path';
import assert from 'node:assert/strict';
import {copyFile,lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import sharp from 'sharp';
import {nativeFrameSmoke} from './check-native-frame-smoke.mjs';

const [binary,destination,commit]=process.argv.slice(2);
assert(binary&&destination&&/^[a-f\d]{12,40}$/i.test(commit||''),'Usage: node check-paired-window.mjs WindowsRuntime/EpikBlox.exe output expected-source-sha');
const savedOnly=binary==='--verify-saved';
if(!savedOnly)assert.equal(process.platform,'win32','This check needs a real Win32 application window');
const out=resolve(destination);
const summary={role:'player',fixture:'private-lab',expectedCommit:commit,visibleVerified:false};
const saved=join(out,'paired');
const saveSummary=()=>writeFile(join(out,'paired-verification.json'),JSON.stringify(summary,null,2));
const absent=error=>{if(error.code==='ENOENT')return [];throw error;};
const owned=/^(?:capture\.jsonl|(?:inner|desk)-\d+\.png)$/;
async function archive(folder){
    if(!folder)return;
    await mkdir(saved,{recursive:true});
    const names=(await readdir(folder)).filter(n=>owned.test(n));assert(names.length<=17,'Unexpected number of capture files');
    for(const name of names){const path=join(folder,name),s=await lstat(path);assert(s.isFile()&&!s.isSymbolicLink()&&s.size<8*1024*1024);await copyFile(path,join(saved,name));}
}
async function worldBytes(image){
    const {width,height}=await sharp(image,{failOn:'truncated'}).metadata();
    return sharp(image,{failOn:'truncated'}).extract({left:Math.floor(width*.22),top:Math.floor(height*.26),width:Math.floor(width*.55),height:Math.floor(height*.49)}).resize(120,80).removeAlpha().toColourspace('srgb').raw().toBuffer();
}
async function differences(samples){
    let previous,maximum=0;
    for(const row of samples){const pixels=await worldBytes(join(saved,row.image));
        if(previous){let count=0;for(let i=0;i<pixels.length;i+=3){if(Math.max(...[0,1,2].map(c=>Math.abs(pixels[i+c]-previous[i+c])))>12)count++;}maximum=Math.max(maximum,count/(pixels.length/3));}
        previous=pixels;
    }
    return maximum;
}
async function validate(rows,receipt){
    const start=rows.find(r=>r.kind==='start'),end=rows.find(r=>r.kind==='end');
    const build=rows.find(r=>r.kind==='capture_build');
    assert.equal(build?.source_commit?.slice(0,commit.length).toLowerCase(),commit.toLowerCase(),'Capture source SHA mismatch');
    summary.build=build;assert.equal(start?.role,'player');assert(end,'Missing paired capture completion record');assert.equal(end.write_errors,0);
    const internal=rows.filter(r=>r.kind==='internal');const desktop=rows.filter(r=>r.kind==='desktop');
    summary.internalSamples=internal.length;summary.desktopResults=desktop.map(r=>({expected:r.expected_token,observed:r.observed_token,result:r.metadata.result}));
    assert(internal.length>=2,'Fewer than two internal readbacks');
    const tokens=new Set();
    for(const r of internal){assert(Number.isSafeInteger(r.expected_token)&&!tokens.has(r.expected_token));tokens.add(r.expected_token);assert.equal(r.token_match,true,'Incorrect marker in pre-swap internal readback');assert.equal(r.observed_token,r.expected_token);assert.equal(r.image,`inner-${r.expected_token}.png`);}
    const renderFrames=rows.filter(r=>r.kind==='render_frame');
    const frameIDs=new Set(renderFrames.map(r=>`${r.frame}/${r.expected_token}`));
    const controlFrames=renderFrames.filter(r=>r.scene==='offline');
    assert(controlFrames.length>=2,'No offline gameplay pose history');
    const firstPose=controlFrames[0];
    const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
    summary.playerDisplacement=Math.max(...controlFrames.map(r=>distance(r.player_position,firstPose.player_position)));
    summary.cameraYawChange=Math.max(...controlFrames.map(r=>Math.abs(r.pose.camera_yaw-firstPose.pose.camera_yaw)));
    assert(summary.playerDisplacement>.05,'Character position did not move');assert(summary.cameraYawChange>.01,'Camera did not turn');
    for(const r of internal){
        const m=r.metadata;assert.equal(m.scene,'offline');assert.equal(m.read_status,2,'Internal readback did not reach READY');
        assert.equal(m.native_marker_matches,true);assert.equal(m.pose.frame,m.frame);assert(frameIDs.has(`${m.frame}/${r.expected_token}`),'Missing corresponding render frame');
        assert.equal(m.window,Number(BigInt(receipt.hwnd)),'GL capture refers to different HWND');
        assert(m.qpc_frequency>0 && Number.isSafeInteger(m.qpc_before) && Number.isSafeInteger(m.qpc_after) && m.qpc_after>=m.qpc_before,'Invalid render timestamps');
        const corresponding=controlFrames.find(f=>f.frame===m.frame && f.expected_token===r.expected_token);
        assert.equal(corresponding.qpc_before_marker,m.qpc_before); assert.equal(corresponding.qpc_after_back_read,m.qpc_after);
    }
    summary.internalWorldChange=await differences(internal);assert(summary.internalWorldChange>.008,'World crop did not change across camera/movement inputs');
    const swaps=rows.filter(r=>r.kind==='swap_return');
    for(const token of tokens){const swap=swaps.find(s=>s.expected_token===token);assert(swap&&swap.end_drawing_returned && swap.swap_observed===1 && swap.swap_succeeded===true,'Expected a successful observed native swap');}
    summary.successfulNativeSwaps=swaps.length;
    const paired=desktop.filter(r=>r.metadata.result==='matched');
    assert(desktop.length>=1,'Desktop capture produced no status');
    for(const r of paired){assert(tokens.has(r.expected_token));const render=internal.find(i=>i.expected_token===r.expected_token);assert.equal(r.metadata.expected_frame,render.metadata.frame);assert(r.metadata.qpc_frequency>0);assert.equal(r.observed_token,r.expected_token);assert.equal(r.token_match,true);assert.equal(r.image,`desk-${r.expected_token}.png`);}
    if(paired.length>=2){summary.visibleWorldChange=await differences(paired);assert(summary.visibleWorldChange>.008,'Matched visible world samples did not change');summary.visibleVerified=true;}
    else {
        assert(desktop.every(r=>['dxgi_unavailable','unsupported_display','protected_content'].includes(r.metadata.result)), 'Desktop samples inconclusive or mismatched; see all observations');
        summary.surface='DXGI unavailable on this host';
    }
    summary.status='internal_verified';if(summary.visibleVerified)summary.status='internal_and_visible_verified';
}
async function exercise({harness,target,profile,alive,pid}){
    const dir=join(profile,'Diagnostics','PairedCapture');let folder;
    const initial=await readdir(dir).catch(absent);
    const started=Date.now();summary.triggerUtcMs=started;summary.pid=pid;
    try{
        summary.containedWindow=await harness.ui(target,'fit-test-window');
        const provenance=(phase)=>promisify(execFile)('pwsh',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./check-frame-modules.ps1',import.meta.url)),'-FixtureProcessId',String(pid),'-Runtime',dirname(binary),'-OutputPath',join(out,'modules-'+phase+'.json')],{timeout:15000});
        await provenance('before');
        const receipt=await harness.ui(target,'key','F8',.27);summary.trigger=receipt;
        assert.equal(receipt.matchedTitle,`EpikBlox [Frame Capture ${commit.slice(0,12)}]`,'Unexpected build title at F8');
        summary.inputEvents=[];
        for(let i=0;Date.now()-started<11500;i++){
            alive();const key=i%4===0?'w':i%4===1?'Right':i%4===2?'s':'Left';
            await harness.ui(target,'key',key,.45);summary.inputEvents.push({key,elapsedMs:Date.now()-started});
        }
        await provenance('after');
        let rows=[];
        while(Date.now()-started<35000){
            alive();
            if(!folder){const candidates=(await readdir(dir,{withFileTypes:true}).catch(absent)).filter(v=>v.isDirectory()&&!initial.includes(v.name));assert(candidates.length<=1,'Multiple new capture runs');if(candidates.length)folder=join(dir,candidates[0].name);}
            if(folder){const text=await readFile(join(folder,'capture.jsonl'),'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});rows=text.split('\n').slice(0,-1).filter(Boolean).map(s=>JSON.parse(s));if(rows.some(r=>r.kind==='end'))break;}
            await delay(150);
        }
        assert(folder,'F8 was queued but the native paired capture did not start');
        await archive(folder);
        await validate(rows,receipt);
    }finally{
        if(!folder){const found=(await readdir(dir,{withFileTypes:true}).catch(absent)).filter(v=>v.isDirectory()&&!initial.includes(v.name));if(found.length===1)folder=join(dir,found[0].name);}
        await archive(folder);await saveSummary();
    }
}
if(savedOnly){
    const previous=JSON.parse(await readFile(join(out,'paired-verification.json'),'utf8'));
    assert.equal(previous.expectedCommit,commit);
    assert.equal(previous.trigger.matchedTitle,`EpikBlox [Frame Capture ${commit.slice(0,12)}]`);
    const rows=(await readFile(join(saved,'capture.jsonl'),'utf8')).trim().split(/\r?\n/).map(l=>JSON.parse(l));
    await validate(rows,previous.trigger);
    await writeFile(join(out,'independent-verification.json'),JSON.stringify(summary,null,2));
    console.log(JSON.stringify(summary));
}else try{await nativeFrameSmoke(binary,out,exercise);console.log(JSON.stringify(summary));}
catch(error){summary.status='incomplete';summary.reason=String(error.message).slice(-2000);await saveSummary();throw error;}
