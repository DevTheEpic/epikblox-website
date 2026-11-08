// Test process only. Observe the real game server's outgoing WebSocket snapshots.
import {createRequire} from 'node:module';
const require = createRequire(new URL('../multiplayer-server/package.json', import.meta.url));
const WebSocket = require('ws');
const send = WebSocket.prototype.send;
let next = 0;
WebSocket.prototype.send = function (data, ...args) {
    const result = send.call(this, data, ...args);
    if (process.connected && typeof data === 'string' && Date.now() >= next && data.startsWith('{"type":"world"')) {
        const frame = JSON.parse(data);
        if (frame.players?.length === 2 || (process.argv.includes('--avatar-soak') && frame.players?.length === 1)) {
            next = Date.now() + 50;
            process.send({players: frame.players.map(({name, p}) => ({name, p}))});
        }
    }
    return result;
};

if(process.argv.includes('--avatar-soak')) {
    const emit=WebSocket.prototype.emit;
    WebSocket.prototype.emit=function (type,...args){
        if(type==='close' && process.connected)process.send({closed:true});
        return emit.call(this,type,...args);
    };
}
