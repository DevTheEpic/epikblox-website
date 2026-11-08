// Observe the loopback test server's real writes and close events.
import {createRequire} from 'node:module';
const require=createRequire(new URL('../multiplayer-server/package.json',import.meta.url));
const WebSocket=require('ws');
const states=new WeakMap();
let id=0;
const send=WebSocket.prototype.send;
WebSocket.prototype.send=function(data,...args){
    const ret=send.call(this,data,...args);
    if(typeof data!=='string' || !data.startsWith('{"type":"world"'))return ret;
    let state=states.get(this);
    if(!state){
        state={id:++id,count:0,start:Date.now()};
        states.set(this,state);
        this.once('close',(code,reason)=>process.send?.({wire:{...state,elapsedMs:Date.now()-state.start,code,reason:reason.toString().slice(0,160)}}));
    }
    state.count++;
    if(state.count%100===0)process.send?.({wire:{...state,elapsedMs:Date.now()-state.start}});
    return ret;
};
