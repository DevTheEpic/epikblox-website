import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import sharp from 'sharp';

const exec=promisify(execFile);
const win=process.platform==='win32';
const driver=fileURLToPath(new URL(win?'./check-studio-win32.py':'./check-studio-window.py',import.meta.url));
const DEFAULT_COLORS={head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b'};

async function extractScene(bytes) {
    const {width,height}=await sharp(bytes).metadata();
    // Omit the toolbar and chat. Compare the world, even when the window resizes.
    return sharp(bytes).extract({left:Math.floor(width*.22),top:Math.floor(height*.25),
        width:Math.floor(width*.55),height:Math.floor(height*.52)}).resize(160,100).removeAlpha().toColourspace('srgb').raw().toBuffer();
}
function changed(a,b) {
    let count=0;
    assert.equal(a.length,b.length);
    for(let i=0;i<a.length;i+=3) {
        if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>12)count++;
    }
    return count/(a.length/3);
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2]);

export async function runAvatarSoak({origin,binary,out,mode,world,outfit,creator,draft,publication,events,requests,resume,replicated,colors}) {
    assert(['studio','player','both'].includes(mode));
    const modes=mode==='both'?['studio','player']:[mode];
    await mkdir(out,{recursive:true});
    const scratch=await mkdtemp(join(tmpdir(),'epik-avatar-'));
    const results=[];
    const final={mode,world,cases:results,assetHashes:outfit.summary,unresolvedEquipped:outfit.unknown};
    const flush=()=>writeFile(join(out,'soak-'+mode+'.json'),JSON.stringify(final,null,2));
    const slowCapture=win && process.env.EPIK_SOAK_SLOW_CAPTURE==='1';
    if(slowCapture)assert.equal(world.sha256,'d782fc64db2a611c5f6a67a4718238912614b0cf21ffcae050d25a3b8799bf73');
    final.slowCapture=slowCapture;
    const controlSeconds=Number(process.env.EPIK_SOAK_CONTROL_SECONDS||8);
    const fullSeconds=Number(process.env.EPIK_SOAK_FULL_SECONDS||185);
    assert(fullSeconds>=3 && fullSeconds<=900 && controlSeconds>=2 && controlSeconds<=90);
    const labels=process.env.EPIK_SOAK_CASES?.split(',')||[...outfit.cases.keys(),'full-rejoin'];
    for(const label of labels)assert(label==='full-rejoin'||outfit.cases.has(label),'Unknown control '+label);
    let child,childError,logs='',wnd,cwd,activeProfile,activeName,activeMode,lastFrame;
    function alive(){
        if(childError) throw childError;
        assert(child && child.exitCode===null && child.signalCode===null,'Window process exited: '+child?.exitCode+' '+logs);
    }
    async function wait(fn,why,timeout=slowCapture?90000:35000) {
        const until=Date.now()+timeout;
        while(Date.now()<until){alive(); if(await fn())return;await delay(110);}
        throw Error(why+' '+JSON.stringify(outfit.counts())+' '+logs);
    }
    const ui=(...args)=>exec(win?'python':'python3',[driver,wnd,...args.map(String)],{timeout:slowCapture?20000:8000});
    const key=(code,seconds)=>ui('key',code,slowCapture?6:seconds);
    let screenshotReleased=0;
    async function frame(name,save=true) {
        const old=new Set(await readdir(cwd));
        let bytes,last=0;
        await wait(async()=>{
            if(slowCapture){
                // raylib captures F12 itself, sampling the key state once per frame.
                // Make a released frame observable before arming another F12 edge.
                const pause=6000-(Date.now()-screenshotReleased);
                if(pause>0)await delay(pause);
                await ui('screenshot-key',cwd);
                screenshotReleased=Date.now();
            }else if(Date.now()-last>800){last=Date.now();try{await ui('key','F12',.15);}catch{}}
            const files=(await readdir(cwd)).filter(f=>!old.has(f)&&/^screenshot\d+\.png$/.test(f));
            if(!files.length)return false;
            const p=join(cwd,files.sort().at(-1));
            try {const b=await readFile(p);await sharp(b,{failOn:'truncated'}).raw().toBuffer();bytes=b;await rm(p);return true;}
            catch{return false;}
        },'No new complete native framebuffer '+name);
        lastFrame=bytes;
        if(save)await writeFile(join(out,name+'.png'),bytes);
        return bytes;
    }
    async function front(name) {
        const path=join(out,name+'-window.png');
        await ui('capture',path);
        const pixels=await extractScene(await readFile(path));
        // Service desktops can expose an entirely black DC. Report that as an
        // unobservable front buffer. The F12 rendering assertion stays active.
        return pixels.some(v=>v>12)?pixels:null;
    }
    async function playButton(bytes){
        // Home's enabled Play triangle is drawn in native client coordinates.
        // Seeing the draft response alone does not prove the editor is on screen.
        const {data,info} = await sharp(bytes).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
        let count=0,minX=info.width,minY=info.height,maxX=0,maxY=0;
        for(let y=8;y<Math.min(info.height*.16,180);y++)for(let x=Math.floor(info.width*.12);x<info.width*.8;x++){
            const i=(y*info.width+x)*info.channels;
            if(Math.abs(data[i]-66)>15||Math.abs(data[i+1]-163)>15||Math.abs(data[i+2]-86)>15)continue;
            minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);count++;
        }
        if(count<15||maxX-minX>70||maxY-minY>80)return null;
        return [(minX+maxX)/2/info.width,(minY+maxY)/2/info.height];
    }
    async function collectDiagnostics(sample,requireComplete=true) {
        if(!activeProfile)return;
        const source=join(activeProfile,'Diagnostics');
        const runs=[];
        try {
            for(const f of await readdir(source))if(/^[A-Za-z0-9_.-]+\.log$/.test(f)){
                const b=await readFile(join(source,f));assert(b.length<=4*1024*1024,'Unbounded diagnostic file');
                await writeFile(join(out,activeName+'-'+f),b);
                const records=b.toString('utf8').split('\n').flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
                if(records.some(r=>r.kind==='session'))runs.push(records);
            }
        }catch(error){if(error.code!=='ENOENT')throw error;}
        if(!sample)return;
        if(!runs.length){
            if(requireComplete)assert(!process.env.EPIK_SOAK_REQUIRE_DIAGNOSTICS,'No diagnostic log in '+activeName);
            return;
        }
        runs.sort((a,b)=>b.find(r=>r.kind==='session').utc_unix_ms-a.find(r=>r.kind==='session').utc_unix_ms);
        const records=runs[0];
        const ready=new Set(records.filter(r=>r.tag==='avatar_gpu_ready').map(r=>r.key));
        const fetched=new Set(records.filter(r=>r.tag==='avatar_http_bytes'||r.tag==='avatar_disk_hit').map(r=>r.key));
        const heartbeat=records.filter(r=>r.kind==='frame'&&r.scene===(sample.mode==='studio'?'studio_play':'player')).at(-1);
        sample.diagnostics={
            heartbeat,
            gpu:records.find(r=>r.kind==='gpu'),
            stallCount:records.filter(r=>r.kind==='stall').length,
            recoveredCount:records.filter(r=>r.kind==='recovered').length,
            maximumPresentAgeMs:Math.max(0,...records.map(r=>r.last_present_age_ms||0)),
            stallObservations:records.filter(r=>r.kind==='stall'||r.kind==='recovered').map(r=>({kind:r.kind,ms:r.ms,scene:r.scene,stage:r.stage,lastPresentAgeMs:r.last_present_age_ms})),
            acceptedGpuAssets:[...ready],
            downloadedAssets:[...fetched],
            glErrors:records.filter(r=>r.tag?.endsWith('_gl_error')).length,
        };
        if(requireComplete && process.env.EPIK_SOAK_REQUIRE_DIAGNOSTICS){
            assert(heartbeat?.present_returns>1 && heartbeat?.world_packets>0,'Missing independent room/presentation counters for '+activeName);
            assert(ready.size>0,'Missing render-thread asset finalization for '+activeName);
            for(const key of fetched)assert(ready.has(key),'Asset reached the HTTP cache but was not committed to GPU: '+key);
        }
    }
    async function stop() {
        if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill();await done;}
        child=undefined;
    }
    try {
        for(const kind of modes)for(const label of labels){
            const control=label==='full-rejoin'?'full':label;
            outfit.select(control);await colors(control==='default'?DEFAULT_COLORS:outfit.colors);
            const name=kind+'-'+label;activeMode=kind;
            // The rejoin case deliberately reuses the completed outfit cache.
            const profile=join(scratch,kind+'-'+control);
            await mkdir(profile,{recursive:true});activeProfile=profile;activeName=name;
            cwd=await mkdtemp(join(scratch,'window-'));
            childError=null;logs='';lastFrame=null;
            const isStudio=kind==='studio';
            const address=isStudio?'epikblox://build?game='+draft.id:'epikblox://play?game=community:'+publication.placeId+':'+publication.revision;
            resume();
            let cursor=events.length;
            child=spawn(binary,[isStudio?'--studio':'--native-pages','--service='+origin,'--data-dir='+profile,address],{
                cwd,stdio:['ignore','pipe','pipe'],env:{...process.env,LOCALAPPDATA:profile,NO_PROXY:'127.0.0.1,localhost'}});
            child.on('error',e=>childError=e);
            for(const stream of [child.stdout,child.stderr])stream.on('data',part=>logs=(logs+part).slice(-6000));
            wnd=(isStudio?'EpikBlox Studio':'EpikBlox')+'#'+child.pid;
            if(isStudio){
                await wait(()=>events.slice(cursor).some(e=>e.key==='GET /api/build/games/'+draft.id),'Editor draft unavailable');
                const sequence=requests.at(-1)?.seq||0;let lastClick=0;
                const preview=()=>requests.find(q=>q.seq>sequence&&q.method==='POST'&&/^\/api\/build\/(?:v[0-9]+\/)?games\/:id\/preview$/.test(q.path));
                await wait(async()=>{
                    if(preview())return true;
                    if(Date.now()-lastClick<900)return false;
                    const screen=await frame(name+'-editor-ready');
                    const point=await playButton(screen);
                    if(point && !preview()){await ui('point',...point);lastClick=Date.now();}
                    return !!preview();
                },'Editor did not submit Play from the visible Home ribbon');
                await wait(()=>{const status=preview()?.status;if(status>=400)throw Error('Studio preview creation HTTP '+status);return status>=200;},'Preview creation response never arrived');
                await wait(()=>events.slice(cursor).some(e=>e.key==='POST /api/build/internal/preview'),'Preview created but its private game server was not reached');
            } else await wait(()=>events.slice(cursor).some(e=>e.key.endsWith(' /api/multiplayer-ticket')),'No new signed ticket for published place');
            let pendingAssetPixelChange;
            if(label==='delayed-accessory'){
                await wait(()=>outfit.waiting(),'The delayed real accessory was never requested');
                try {
                    const initial=await extractScene(await frame(name+'-loading'));
                    await key('Right',.45);
                    const during=await extractScene(await frame(name+'-loading-orbit'));
                    pendingAssetPixelChange=+changed(initial,during).toFixed(3);
                    assert(outfit.waiting(),'Asset hold timed out before drawing was verified');
                    assert(pendingAssetPixelChange>.008,'Drawing stopped while the asset request was held');
                }finally{outfit.release();}
            }
            await wait(()=>(outfit.allRequested() || label==='full-rejoin' && outfit.counts().profiles>0) && replicated().some(p=>p.name===creator),'Appearance requests or live actor missing');
            // Warm rejoin will serve textures and meshes from disk without HTTP.
            const started=Date.now();
            const pose=()=>replicated().find(p=>p.name===creator)?.p;
            const sample={mode:kind,variant:label,inputMovement:[],pixelChanges:[],windowEvents:[],cameraInputs:0,frames:0};
            if(pendingAssetPixelChange!==undefined)sample.pendingAssetPixelChange=pendingAssetPixelChange;
            results.push(sample);await flush();
            const full=label==='full';
            const seconds=full?fullSeconds:controlSeconds;
            let previous=await extractScene(await frame(name+'-initial'));sample.frames++;
            let cycle=0,hidden=false,resized=false;
            if(full){
                const visibleA=await front(name+'-before-orbit');
                await key('Right',.42);
                const turned=await extractScene(await frame(name+'-orbit'));
                sample.cameraOnlyPixelChange=+changed(previous,turned).toFixed(3);
                assert(sample.cameraOnlyPixelChange>.008,'Camera-only orbit did not change rendered world');
                sample.frames++;previous=turned;
                const visibleB=await front(name+'-after-orbit');
                sample.frontCapture=(visibleA&&visibleB)?'available':'OS capture returned black';
                if(visibleA && visibleB){
                    sample.presentedOrbitPixelChange=+changed(visibleA,visibleB).toFixed(3);
                    assert(sample.presentedOrbitPixelChange>.008,'Presented window stayed frozen during camera rotation');
                }
            }
            while(Date.now()-started<seconds*1000 || cycle<(slowCapture?4:1)) {
                const before=pose();assert(before);
                const walk=cycle%2?'w':'s';
                let moved=0, lastInput=0;
                await wait(async()=>{
                    const p=pose();if(p)moved=distance(before,p);
                    if(moved>.2)return true;
                    // A whole synthetic key interval can pass while the new scene is loading.
                    // Require an actual server position change, retrying the input for a bounded time.
                    if(Date.now()-lastInput>900){await key(walk,.45);lastInput=Date.now();}
                    return false;
                },'No authoritative movement after '+walk,slowCapture?45000:9000);
                sample.inputMovement.push(+moved.toFixed(2));
                await key(cycle%2?'Left':'Right',.30);sample.cameraInputs++;
                const pixels=await frame(name+'-motion',false);sample.frames++;
                const view=await extractScene(pixels);
                const delta=changed(previous,view);
                assert(delta>.008,'Frozen world pixels in '+name+' after walking/turning: '+delta);
                sample.pixelChanges.push(+delta.toFixed(3));previous=view;
                if(full && !resized && (Date.now()-started)>seconds*1000*.23) {
                    await ui('resize',960,640);await delay(500);await frame(name+'-resized');
                    sample.windowEvents.push('resize');resized=true;
                }
                if(full && !hidden && (Date.now()-started)>seconds*1000*.52) {
                    await ui('minimize');await delay(1200);await ui('restore');await delay(400);
                    await frame(name+'-restored');sample.windowEvents.push(win?'minimize/restore':'unmap/map');hidden=true;
                }
                cycle++;
                if(seconds>15)await delay(1700);
            }
            if(full){
                const visibleA=await front(name+'-end');
                await key('Left',.45);
                const visibleB=await front(name+'-end-orbit');
                if(visibleA&&visibleB){
                    sample.finalPresentedOrbitPixelChange=+changed(visibleA,visibleB).toFixed(3);
                    assert(sample.finalPresentedOrbitPixelChange>.008,'Final output on the window stopped updating');
                }
            }
            await frame(name+'-final');sample.frames++;
            sample.playSeconds=+( (Date.now()-started)/1000).toFixed(1);
            sample.fetches=outfit.counts();
            await collectDiagnostics(sample);
            if(isStudio){cursor=events.length;await ui('stop');
                await wait(()=>events.slice(cursor).some(e=>/^POST \/api\/build\/previews\/.+\/stop$/.test(e.key)),'Stop did not close the preview');}
            else {
                cursor=events.length;await key('Escape',.15);await delay(220);
                if(slowCapture)await frame(name+'-menu');
                await key('l',.15);await delay(240);
                if(slowCapture)await frame(name+'-leave-confirmation');
                await ui('confirm-leave');
                await wait(()=>events.slice(cursor).some(e=>e.key==='WS close'),'Leave did not close the live player socket');
            }
            // Include slow frames during Stop/Leave as well as active play in the report.
            if(slowCapture)await collectDiagnostics(sample);
            await stop();
            console.log(JSON.stringify({mode:kind,variant:label,seconds:sample.playSeconds,frames:sample.frames,minPixelChange:Math.min(...sample.pixelChanges),windowEvents:sample.windowEvents}));
            await flush();
        }
    }catch(e){
        final.error=e.message;final.lastRequests=requests.slice(-24);
        if(slowCapture){
            const observation={mode:activeMode,case:activeName};
            await collectDiagnostics(observation,false);
            final.interrupted=observation;
        }
        if(lastFrame)await writeFile(join(out,'last-'+(activeName||mode)+'-frame.png'),lastFrame);
        await flush();throw e;
    }finally{await collectDiagnostics();await stop();await rm(scratch,{recursive:true,force:true});}
}
