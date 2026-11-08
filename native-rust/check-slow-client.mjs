// Real native GameSession consumers and real room serialization, no renderer or live account.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
export async function checkSlowClient({gameId,creator,visitor,peer,quit,expectPeer,joined,wire}){
    const expectedFailure=process.env.EPIK_SLOW_BASELINE==='1';
    const a=peer(creator,gameId);
    await expectPeer(a,joined('#45b86c',1,creator),'Missing green first join');
    a.child.stdin.write('forward\n');
    const pre=await expectPeer(a,s=>s.ack>15 && s.authority[2]>6,'Initial movement was not acknowledged');
    a.child.stdin.write('stop\nslow\n');
    const started=Date.now();
    await delay(8000);
    const b=peer(visitor,gameId);
    const blue=await expectPeer(b,joined('#0088ff',2,visitor),'Visitor did not join');
    assert(blue.players.find(p=>p.name===creator)?.p[2]>6,'Visitor did not see server movement');
    await delay(11000);
    await quit(b);
    await delay(Math.max(0,started+51000-Date.now()));
    const timeMs=Date.now()-started;
    const slowPolls=a.latest?.slowPolls;
    assert(slowPolls>=18&&slowPolls<=21,'Expected one consuming poll every 2.5 seconds');
    a.child.stdin.write('drain\n');
    if(expectedFailure){
        let reason;
        try{await expectPeer(a,()=>false,'Observe original terminal close');}catch(e){reason=a.latest?.failure;}
        assert.equal(reason,'The game is not consuming network data.');
        const closed=wire.find(e=>e.id===1&&e.code!==undefined);
        assert(closed?.code,'Missing server-side transport closure');
        const hz=closed.count*1000/closed.elapsedMs;
        assert(hz>17&&hz<23);
        console.log(JSON.stringify({baseline:true,timeMs,slowPolls,reason,closed,hz,states:a.history}));
        return;
    }
    const recovered=await expectPeer(a,joined('#b54747',1,creator),'Original actor did not see PlayerRemoving');
    assert.deepEqual(a.history,['#45b86c','#0088ff','#b54747'],'Changes must survive the delayed consumer in order');
    assert(!wire.some(e=>e.id===1&&e.code!==undefined),'Slow consumer disconnected from its original socket');
    const last=wire.filter(e=>e.id===1).at(-1);
    assert(last?.count>=900,'Insufficient sustained world traffic');
    const hz=last.count*1000/last.elapsedMs;assert(hz>17&&hz<23);
    a.child.stdin.write('resume\nbackward\n');
    const after=await expectPeer(a,s=>s.ack>pre.ack && s.authority[2]<recovered.authority[2]-3,'Movement after the slow period was not acknowledged');
    console.log(JSON.stringify({baseline:false,timeMs,slowPolls,worlds:last.count,hz,states:a.history,initialPosition:pre.authority,finalPosition:after.authority,initialAck:pre.ack,finalAck:after.ack,socketClosed:false}));
}
