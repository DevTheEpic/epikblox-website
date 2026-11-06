import {EventEmitter} from 'node:events';
export class RoomSocket111 extends EventEmitter {
 constructor(socket){super();this.socket=socket;this.transport='websocket';this.closed=false;
  socket.addEventListener('message',event=>{if(this.closed)return;const binary=typeof event.data!=='string';this.emit('activity');this.emit('message',Buffer.from(event.data),binary);});
  const close=event=>{if(this.closed)return;this.closed=true;this.emit('close',event.code||1006,Buffer.from(event.reason||''));};
  socket.addEventListener('close',close);socket.addEventListener('error',()=>{this.emit('error',new Error('WebSocket error'));close({code:1006});});
 }
 get readyState(){return this.closed?3:this.socket.readyState;}
 get bufferedAmount(){return this.socket.bufferedAmount||0;}
 send(message){if(this.readyState===1)this.socket.send(message);}
 close(code=1000,reason=''){if(this.closed)return;this.socket.close(code,reason);this.closed=true;this.emit('close',code,Buffer.from(reason));}
 terminate(){this.close(1013,'Connection closed');}
 // Workers handles protocol ping frames. Incoming gameplay traffic proves liveness.
 ping(){}
}
