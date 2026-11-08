import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {mkdtempSync} from 'node:fs';
import sharp from 'sharp';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {captureDriver} from './check-capture-driver.mjs';
const windows=process.platform==='win32';
const driver=fileURLToPath(new URL(windows?'./check-studio-win32.py':'./check-studio-window.py', import.meta.url));

// This lane drives the production executable and reads back the frames it draws. It is
// separate from the headless protocol lane so both work on non-graphical hosts.
export async function checkWindows({origin,editor,draft,request,creator,replicated,resume,observed,out,binary}) {
    const dir=await mkdtemp(join(tmpdir(),'epik-studio-gui-'));
    const output=resolve(out);await mkdir(output,{recursive:true});
    const path=`/api/build/games/${draft.id}`;
    const lighting=process.env.EPIK_CHECK_LIGHT_CONTROLS==='1';
    const writePath=`/api/build/${lighting?'v4':'v2'}/games/${draft.id}`;
    const children=[];
    const captures=new Map();
    let studio;
    let logs='';
    const launch=(name,address,options=[])=>{
        resume(name==='visitor'); // Restore the test account's existing, previously signed-in local session.
        const cwd=mkdtempSync(join(dir,name+'-frames-'));
        const proc=spawn(binary,[...options,`--service=${origin}`,`--data-dir=${join(dir,name)}`,address],{cwd,stdio:['ignore','pipe','pipe'],env:{...process.env,EPIK_NO_AUDIO:'1',LIBGL_ALWAYS_SOFTWARE:'1'}});
        if(name==='studio')studio=`EpikBlox Studio#${proc.pid}`;
        captures.set(name==='studio'?studio:`EpikBlox#${proc.pid}`,cwd);
        proc.fixtureRole=name;
        console.log(`Launched ${name} pid ${proc.pid}`);
        proc.once('exit',(code,signal)=>console.log(`Exited ${name} pid ${proc.pid}: ${code===null?signal:'0x'+(code>>>0).toString(16)}`));
        children.push(proc);for(const stream of [proc.stdout,proc.stderr])stream.on('data',data=>logs=(logs+data).slice(-32000));return proc;
    };
    const wait=async(fn,why)=>{const until=Date.now()+25000;while(Date.now()<until){if(await fn())return;const died=children.find(p=>p.exitCode!==null);if(died)throw Error(`${why}: ${died.fixtureRole} pid ${died.pid} exited 0x${(died.exitCode>>>0).toString(16)}: ${logs}`);await delay(100);}throw Error(`${why}: ${logs}`);};
    const harness=captureDriver(output,driver,windows?'python':'python3');
    const ui=harness.ui;
    const photo=async(target,filename)=>{
        const pid=Number(target.split('#').at(-1));
        const child=children.find(p=>p.pid===pid);
        const alive=()=>{if(!child || child.exitCode!==null || child.signalCode!==null)throw Error(`Target ${target} exited: ${child?.exitCode} ${child?.signalCode}`);};
        const result=await harness.frame({target,cwd:captures.get(target),name:filename,timeout:25000,hold:.22,alive});
        await writeFile(join(output,'native-'+filename+'.png'),result.bytes);
        return result.bytes;
    };
    try {
        const initial=launch('studio',`epikblox://build?game=${draft.id}`,['--studio']);
        await wait(()=>observed(`GET ${path}`),'Studio did not open the actual draft');
        await delay(1000);
        await photo(studio,'studio-empty');
        await ui(studio,'click',535,53); // Toolbar > Join Beacon
        // This lane exercises the new period tools against an isolated real server.
        if (process.env.EPIK_CLASSIC_TOOL_QA === '1') {
            await delay(200);
            await ui(studio,'click',330,31); // Raise
            await ui(studio,'click',286,31); // Rotate a quarter turn
            await ui(studio,'click',133,53); // Unanchor
            await ui(studio,'click',162,53); // Apply the default bright-red paint
            await ui(studio,'click',60,31);
            let verified;
            await wait(async()=>{
                const result=await request(path,'GET',editor);
                const brick=result.world.parts.find(p=>p.id==='beacon');
                if(!brick || brick.color?.toLowerCase()!=='#c4281c' || brick.anchored!==false || Math.abs(brick.q[1])<.65)return false;
                verified=brick;return true;
            },'Classic toolbar edits did not reach the saved place');
            console.log(JSON.stringify({position:verified.p,orientation:verified.q,paint:verified.color,anchored:verified.anchored}));
            await photo(studio,'studio-2008');
            await ui(studio,'click',336,10); // Help
            await photo(studio,'studio-help');
            return;
        }
        if(lighting){
            // The Properties dock follows the right and bottom client edges. Once
            // scrolled down, its last button is 161 logical pixels above the bottom.
            const rowY = rowsAboveLast => -161 - rowsAboveLast * 30;
            const bottom = async stage => {
                let previous;
                for (let attempt = 0; attempt < 8; attempt++) {
                    await ui(studio, 'scroll', -130, -80, -32);
                    await delay(180);
                    const frame = await photo(studio, stage);
                    const {width, height} = await sharp(frame).metadata();
                    // Row outlines move with scrolling. This strip excludes the caret,
                    // viewport and status bar. Slow renderers can coalesce wheel events.
                    const top = Math.floor(height * 0.6);
                    const strip = await sharp(frame).extract({
                        left: Math.floor(width * 0.985), top, width: 2,
                        height: Math.floor(height * 0.95) - top,
                    }).greyscale().raw().toBuffer();
                    if (previous?.equals(strip)) return;
                    previous = strip;
                }
                throw Error('Properties did not settle at the bottom for ' + stage);
            };
            const property = async row => {
                await ui(studio, 'click', -136, rowY(row));
                await delay(120);
            };
            const value = async (row, text) => {
                await ui(studio, 'click', -96, rowY(row));
                await ui(studio, 'replace-field', text);
                await delay(150);
            };
            await bottom('part-materials');
            await value(3,'0.42'); // Roughness
            await value(2,'0.37'); // Metalness
            await property(0); // Add Point
            await photo(studio,'point-light');
            // The type selector stays under the pointer when the inspector expands.
            // At the bottom of a short window this row is clipped above Properties.
            await property(0); // Point to Spot
            await bottom('spot-light');
            await value(5,'47.5'); // Range
            await value(4,'7.25'); // Brightness
            await value(3,'83'); // Cone angle
            await value(2,'#ffe0a8'); // Color
            await property(1); // Emission face
            await property(0); // Shadow switch
            await photo(studio,'edited-light');
        }
        await delay(300);assert(!observed(`PUT ${writePath}`),'Editing unexpectedly saved the draft');
        await ui(studio,'click',82,31); // Open Publish confirmation.
        await delay(200);
        await ui(studio,'click',60,31); // The Save button underneath must be inert.
        await delay(250);
        assert(!observed(`PUT ${writePath}`),'A click passed through the Publish confirmation');
        await ui(studio,'click',636,156); // Cancel returns control to the draft.
        await delay(200);
        await ui(studio,'click',60,31); // Save the edited draft.
        await wait(()=>observed(`PUT ${writePath}`),'Save did not persist the edited draft');
        await photo(studio,'studio-join-beacon');
        const saved=observed(`PUT ${writePath}`).value;
        if(lighting){
            const savedDocument=await request(path,'GET',editor);
            const beacon=savedDocument.world.parts.find(p=>p.id==='beacon');
            console.log(JSON.stringify({savedLight:beacon.light,roughness:beacon.roughness,metalness:beacon.metalness}));
            assert(Math.abs(beacon.roughness-.42)<.0001);assert.equal(beacon.metalness,.37);
            assert.deepEqual(beacon.light,{kind:'Spot',range:47.5,brightness:7.25,angle:83,color:'#ffe0a8',face:'Back',shadows:false});
        }
        assert(Number.isSafeInteger(saved.revision));
        const closed=once(initial,'exit');initial.kill();await closed;
        children.splice(children.indexOf(initial),1);
        const cursor=observed().length;
        launch('studio',`epikblox://build?game=${draft.id}`,['--studio']);
        const reopened=()=>observed().slice(cursor).find(e=>e.key===`GET ${path}` && e.value?.revision===saved.revision);
        await wait(reopened,'Fresh Studio process did not reload the saved revision');
        assert.deepEqual(reopened().value.world.parts.map(p=>p.id),['baseplate','spawn','beacon']);
        assert.deepEqual(reopened().value.world.scripts.map(s=>s.id),['join-colors','welcome-ui']);
        await photo(studio,'studio-reopened');
        await ui(studio,'click',381,31); // Toolbar > Play
        await wait(()=>observed(`POST ${lighting?writePath:path}/preview`),'Play did not create a preview');
        await wait(()=>observed('POST /api/build/internal/preview'),'Test client never entered the real game server');
        await photo(studio,'studio-play');
        await ui(studio,'stop'); // Centered Stop button in the playtest HUD
        await wait(()=>observed(undefined,/^POST \/api\/build\/previews\/[\da-f-]+\/stop$/),'Stop did not revoke the Studio play test');
        await delay(500);await ui(studio,'click',82,31); // Toolbar > Publish
        await delay(250);await ui(studio,'click',473,156); // Confirm publication
        await wait(()=>observed(`POST ${writePath}/publish`),'Editor did not publish');
        await photo(studio,'studio-published');
        const document=await request(path,'GET',editor);
        assert.equal(document.world.parts.find(p=>p.id==='beacon').color,'#a34c43');
        assert.equal(document.world.scripts.length,2);
        if(lighting)assert.deepEqual(document.world,reopened().value.world,'Testing changed the saved lighting');
        const publication=observed(`POST ${writePath}/publish`).value;
        assert(publication.published);
        if(lighting){
            const map=await request(`/api/community-games/${publication.placeId}/map?revision=${publication.revision}`,'GET','');
            const beacon=map.parts.find(p=>p.id==='beacon');
            const savedBeacon = document.world.parts.find(p => p.id === 'beacon');
            assert.deepEqual(beacon.light, savedBeacon.light);
            assert.equal(beacon.roughness, savedBeacon.roughness);
            assert.equal(beacon.metalness, savedBeacon.metalness);
            console.log(JSON.stringify({publishedLight:beacon.light,roughness:beacon.roughness,metalness:beacon.metalness}));
        }
        const address=`epikblox://play?game=community:${publication.placeId}:${publication.revision}`;
        const publishedCursor=observed().length;
        const player=launch('player',address,['--native-pages']);
        const first=`EpikBlox#${player.pid}`;
        await wait(()=>observed().slice(publishedCursor).some(event=>event.key==='POST /api/build/internal/publication'),'Separate player did not load the publication');
        const countPixels=async(file,kind)=>{
            const filename=join(output,'native-'+file+'.png');
            const {width,height}=await sharp(filename).metadata();
            // The beacon rises above the avatar. Sample its upper face to exclude clothing and HUD.
            const pixels=await sharp(filename).toColorspace('srgb').removeAlpha().extract({left:Math.floor(width*.43),top:Math.floor(height*.34),width:Math.floor(width*.14),height:Math.floor(height*.068)}).raw().toBuffer();
            let count=0;
            for(let i=0;i<pixels.length;i+=3){const [r,g,b]=pixels.subarray(i,i+3);
                if(kind==='green' ? g>28&&g>1.6*r&&g>1.18*b : b>35&&b>1.34*g&&b>2.6*r)count++;
            }
            return count;
        };
        let green;
        await wait(async()=>{
            await photo(first,'published-game');
            green=await countPixels('published-game','green');
            return green>500;
        },'First native window did not paint the green beacon');
        const guest=launch('visitor',address,['--native-pages']);
        const second=`EpikBlox#${guest.pid}`;
        await wait(async()=>{await photo(second,'observer');return await countPixels('observer','blue')>500;},'Late joiner did not draw the blue beacon');
        if (windows) {
            // The visitor remains in the room. Minimize its window before requesting
            // foreground input for the first player on the shared runner desktop.
            await ui(second, 'minimize');
        }
        await wait(async()=>{await photo(first,'published-two-players');return await countPixels('published-two-players','blue')>500;},'First player never rendered the second join');
        const blueFirst=await countPixels('published-two-players','blue');const blueSecond=await countPixels('observer','blue');
        assert(blueFirst>500 && blueSecond>500,'Both real native windows must show the server script change');
        console.log(JSON.stringify({greenPixels:green,bluePixelsInTwoWindows:[blueFirst,blueSecond]}));
        const authoritative=()=>replicated().find(p=>p.name===creator)?.p;
        await wait(()=>Array.isArray(authoritative()),'No two-player server snapshot before walking');
        const before=authoritative();let distance=0;
        await ui(first,'key','s',.9);
        await wait(()=>{
            const current=authoritative();
            if (current) distance=Math.hypot(current[0]-before[0],current[2]-before[2]);
            return distance>1;
        },'Movement was not replicated with two players connected');
        console.log(JSON.stringify({authoritativeWalkStuds:distance}));
        await photo(first,'published-after-walk');
        console.log(JSON.stringify({graphicalStudio:true,reopenedSavedRevision:saved.revision,graphicalSeparatePlayer:true,game:address,captures:output}));
    } finally {
        await Promise.all(children.map(async proc=>{if(proc.exitCode===null&&proc.signalCode===null){const end=once(proc,'exit');proc.kill();await end;}}));
        await rm(dir,{force:true,recursive:true});
    }
}
