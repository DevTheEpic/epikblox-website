import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readdir,readFile,writeFile,rm} from 'node:fs/promises';
import {mkdtempSync} from 'node:fs';
import sharp from 'sharp';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const windows=process.platform==='win32';
const driver=fileURLToPath(new URL(windows?'./check-studio-win32.py':'./check-studio-window.py', import.meta.url));

// This lane drives the production executable and reads back the frames it draws. It is
// separate from the headless protocol lane so both work on non-graphical hosts.
export async function checkWindows({origin,editor,draft,request,creator,replicated,resume,observed,out,binary}) {
    const dir=await mkdtemp(join(tmpdir(),'epik-studio-gui-'));
    const output=resolve(out);await mkdir(output,{recursive:true});
    const path=`/api/build/games/${draft.id}`;
    const writePath=`/api/build/v2/games/${draft.id}`;
    const children=[];
    const captures=new Map();
    const studio='EpikBlox Studio';
    let logs='';
    const launch=(name,address,options=[])=>{
        resume(name==='visitor'); // Restore the test account's existing, previously signed-in local session.
        const cwd=mkdtempSync(join(dir,name+'-frames-'));
        const proc=spawn(binary,[...options,`--service=${origin}`,`--data-dir=${join(dir,name)}`,address],{cwd,stdio:['ignore','pipe','pipe'],env:{...process.env,EPIK_NO_AUDIO:'1',LIBGL_ALWAYS_SOFTWARE:'1'}});
        captures.set(name==='studio'?studio:`EpikBlox#${proc.pid}`,cwd);
        proc.fixtureRole=name;
        console.log(`Launched ${name} pid ${proc.pid}`);
        proc.once('exit',(code,signal)=>console.log(`Exited ${name} pid ${proc.pid}: ${code===null?signal:'0x'+(code>>>0).toString(16)}`));
        children.push(proc);for(const stream of [proc.stdout,proc.stderr])stream.on('data',data=>logs=(logs+data).slice(-32000));return proc;
    };
    const wait=async(fn,why)=>{const until=Date.now()+25000;while(Date.now()<until){if(await fn())return;const died=children.find(p=>p.exitCode!==null);if(died)throw Error(`${why}: ${died.fixtureRole} pid ${died.pid} exited 0x${(died.exitCode>>>0).toString(16)}: ${logs}`);await delay(100);}throw Error(`${why}: ${logs}`);};
    const ui=async(name,...args)=>exec(windows?'python':'python3',[driver,name,...args.map(String)]);
    // On headless Windows, the desktop compositor can return a black client
    // rectangle. F12 uses raylib's real framebuffer readback on both platforms.
    const photo=async(name,filename)=>{
        const cwd=captures.get(name);
        const old=new Set(await readdir(cwd));
        let bytes, nextKeyAt=0;
        await wait(async()=>{
            // Loading a map can span the entire first key press. Retry until
            // this process produces a fresh PNG, never reuse a previous frame.
            if (Date.now()>=nextKeyAt) {
                try {await ui(name,'key','F12',.22);}
                catch (error) {
                    if (!/no visible (?:X )?window/i.test(error.stderr || '')) throw error;
                }
                nextKeyAt=Date.now()+750;
            }
            const files=(await readdir(cwd)).filter(f=>/^screenshot\d+\.png$/.test(f) && !old.has(f));
            if (!files.length) return false;
            try {
                const candidate=await readFile(join(cwd,files.sort().at(-1)));
                await sharp(candidate,{failOn:'truncated'}).raw().toBuffer();
                bytes=candidate;
                return true;
            } catch {return false;}
        },`No complete framebuffer PNG from ${name}`);
        await writeFile(join(output,'native-'+filename+'.png'),bytes);
    };
    try {
        const initial=launch('studio',`epikblox://build?game=${draft.id}`,['--studio']);
        await wait(()=>observed(`GET ${path}`),'Studio did not open the actual draft');
        await delay(1000);
        await photo(studio,'studio-empty');
        await ui(studio,'click',607,55); // Home > Join Beacon
        await delay(300);assert(!observed(`PUT ${writePath}`),'Editing unexpectedly saved the draft');
        await ui(studio,'click',523,54); // Open Publish confirmation.
        await delay(200);
        await ui(studio,'click',445,55); // The Save button underneath must be inert.
        await delay(250);
        assert(!observed(`PUT ${writePath}`),'A click passed through the Publish confirmation');
        await ui(studio,'click',636,200); // Cancel returns control to the draft.
        await delay(200);
        await ui(studio,'click',445,55); // Save the edited draft.
        await wait(()=>observed(`PUT ${writePath}`),'Save did not persist the edited draft');
        await photo(studio,'studio-join-beacon');
        const saved=observed(`PUT ${writePath}`).value;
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
        await ui(studio,'click',358,55); // Home > Play
        await wait(()=>observed(`POST ${path}/preview`),'Play did not create a preview');
        await wait(()=>observed('POST /api/build/internal/preview'),'Test client never entered the real game server');
        await photo(studio,'studio-play');
        await ui(studio,'click',550,18); // Stop button in play-test HUD
        await wait(()=>observed(undefined,/^POST \/api\/build\/previews\/[\da-f-]+\/stop$/),'Stop did not revoke the Studio play test');
        await delay(500);await ui(studio,'click',523,54); // Home > Publish
        await delay(250);await ui(studio,'click',473,200); // Confirm publication
        await wait(()=>observed(`POST ${writePath}/publish`),'Editor did not publish');
        await photo(studio,'studio-published');
        const document=await request(path,'GET',editor);
        assert.equal(document.world.parts.find(p=>p.id==='beacon').color,'#a34c43');
        assert.equal(document.world.scripts.length,2);
        const publication=observed(`POST ${writePath}/publish`).value;
        assert(publication.published);
        const address=`epikblox://play?game=community:${publication.placeId}:${publication.revision}`;
        const publishedCursor=observed().length;
        const player=launch('player',address,['--native-pages']);
        const first=`EpikBlox#${player.pid}`;
        await wait(()=>observed().slice(publishedCursor).some(event=>event.key==='POST /api/build/internal/publication'),'Separate player did not load the publication');
        const countPixels=async(file,kind)=>{
            const filename=join(output,'native-'+file+'.png');
            const {width,height}=await sharp(filename).metadata();
            const pixels=await sharp(filename).toColorspace('srgb').removeAlpha().extract({left:Math.floor(width*.1),top:Math.floor(height*.175),width:Math.floor(width*.8),height:Math.floor(height*.65)}).raw().toBuffer();
            let count=0;
            for(let i=0;i<pixels.length;i+=3){const [r,g,b]=pixels.subarray(i,i+3);
                if(kind==='green' ? g>65&&Math.abs(r/g-69/184)<.018&&Math.abs(b/g-108/184)<.018 : b>80&&r/b<.03&&Math.abs(g/b-136/255)<.03)count++;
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
