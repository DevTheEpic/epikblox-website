import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const windows=process.platform==='win32';
const driver=fileURLToPath(new URL(windows?'./check-studio-win32.py':'./check-studio-window.py', import.meta.url));

// This lane drives the production executable and captures its X window. It is
// separate from the headless protocol lane so both work on non-graphical hosts.
export async function checkWindows({origin,editor,draft,request,resume,observed,out,binary}) {
    const dir=await mkdtemp(join(tmpdir(),'epik-studio-gui-'));
    const output=resolve(out);await mkdir(output,{recursive:true});
    const path=`/api/build/games/${draft.id}`;
    const writePath=`/api/build/v2/games/${draft.id}`;
    const children=[];
    const studio='EpikBlox Studio';
    let logs='';
    const launch=(name,address,options=[])=>{
        resume(name==='visitor'); // Restore the test account's existing, previously signed-in local session.
        const proc=spawn(binary,[...options,`--service=${origin}`,`--data-dir=${join(dir,name)}`,address],{stdio:['ignore','pipe','pipe'],env:{...process.env,EPIK_NO_AUDIO:'1',LIBGL_ALWAYS_SOFTWARE:'1'}});
        children.push(proc);for(const stream of [proc.stdout,proc.stderr])stream.on('data',data=>logs=(logs+data).slice(-32000));return proc;
    };
    const wait=async(fn,why)=>{for(let i=0;i<180;i++){if(await fn())return;const died=children.find(p=>p.exitCode!==null);if(died)throw Error(`Native app exited ${died.exitCode}: ${logs}`);await delay(100);}throw Error(`${why}: ${logs}`);};
    const ui=async(name,...args)=>exec(windows?'python':'python3',[driver,name,...args.map(String)]);
    const photo=async(name,filename)=>{await delay(700);await ui(name,'capture',join(output,'native-'+filename+'.png'));};
    try {
        const initial=launch('studio',`epikblox://build?game=${draft.id}`,['--studio']);
        await wait(()=>observed(`GET ${path}`),'Studio did not open the actual draft');
        await delay(1000);
        await photo(studio,'studio-empty');
        await ui(studio,'click',607,55); // Home > Join Beacon
        await delay(300);assert(!observed(`PUT ${writePath}`),'Editing unexpectedly saved the draft');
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
        const player=launch('player',address,['--native-pages']);
        const first=`EpikBlox#${player.pid}`;
        await wait(()=>observed('POST /api/build/internal/publication'),'Separate player did not load the publication');
        await photo(first,'published-game');
        const countPixels=async(file,kind)=>{
            const filename=join(output,'native-'+file+'.png');
            const {default:sharp}=await import('sharp');
            const {width,height}=await sharp(filename).metadata();
            const pixels=await sharp(filename).toColorspace('srgb').removeAlpha().extract({left:Math.floor(width*.1),top:Math.floor(height*.175),width:Math.floor(width*.8),height:Math.floor(height*.65)}).raw().toBuffer();
            let count=0;
            for(let i=0;i<pixels.length;i+=3){const [r,g,b]=pixels.subarray(i,i+3);
                if(kind==='green' ? g>65&&Math.abs(r/g-69/184)<.018&&Math.abs(b/g-108/184)<.018 : b>80&&r/b<.03&&Math.abs(g/b-136/255)<.03)count++;
            }
            return count;
        };
        const green=await countPixels('published-game','green');assert(green>500,'First native window did not paint the green beacon');
        const guest=launch('visitor',address,['--native-pages']);
        const second=`EpikBlox#${guest.pid}`;
        await wait(async()=>{try{await ui(second,'capture',join(output,'native-observer.png'));return await countPixels('observer','blue')>500;}catch{return false;}},'Late joiner did not draw the blue beacon');
        await photo(first,'published-two-players');
        const blueFirst=await countPixels('published-two-players','blue');const blueSecond=await countPixels('observer','blue');
        assert(blueFirst>500 && blueSecond>500,'Both real native windows must show the server script change');
        await ui(first,'key','s',.9);await photo(first,'published-after-walk');
        console.log(JSON.stringify({greenPixels:green,bluePixelsInTwoWindows:[blueFirst,blueSecond]}));
        console.log(JSON.stringify({graphicalStudio:true,reopenedSavedRevision:saved.revision,graphicalSeparatePlayer:true,game:address,captures:output}));
    } finally {
        await Promise.all(children.map(async proc=>{if(proc.exitCode===null&&proc.signalCode===null){const end=once(proc,'exit');proc.kill();await end;}}));
        await rm(dir,{force:true,recursive:true});
    }
}
