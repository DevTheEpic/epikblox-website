const keyPattern=/^(?:b:[a-zA-Z0-9_{}:-]{1,96}|n:[1-9]\d{0,10})$/;
const classPattern=/^[A-Za-z][A-Za-z0-9]{0,63}$/;
const limit=8*1024*1024;
const entryBytes=entry=>entry ? Buffer.byteLength(entry.xml||'')+160 : 0;

export class SharedStorage {
  constructor(){this.current=new Map();this.changed=new Map();this.bytes=0;}
  record(id,parent,type,hex){
    if(!keyPattern.test(id))throw Error('Invalid shared object identity.');
    let entry;
    if(parent==='-' && type==='-' && hex==='-')entry={id,parent:null};
    else{
      if((parent!=='root' && !keyPattern.test(parent)) || !classPattern.test(type) || /^(?:ServerScriptService|ServerStorage|ReplicatedStorage)$/.test(type) ||
          !hex || hex.length%2 || hex.length>512*1024 || /[^a-f0-9]/.test(hex))throw Error('Invalid shared storage update.');
      entry={id,parent,objectType:type,xml:Buffer.from(hex,'hex').toString('utf8')};
    }
    const prev=this.current.get(id),discard=entry.parent===null && id.startsWith('n:');
    const bytes=this.bytes-entryBytes(prev)+(discard?0:entryBytes(entry));
    if(bytes>limit || (!discard && !prev && this.current.size>=100000) || (!this.changed.has(id) && this.changed.size>=100000))throw Error('Live ReplicatedStorage changes exceed the room budget.');
    this.bytes=bytes;
    if(discard)this.current.delete(id);else this.current.set(id,entry);
    this.changed.set(id,entry);
  }
  changes(){const updates=[...this.changed.values()];this.changed.clear();return updates;}
}
export class SharedStorageStream{
  constructor(state){this.batch=[...state.current.values()];this.offset=0;this.pending=new Map();this.pendingBytes=0;this.revision=1;}
  enqueue(updates){
    for(const item of updates){
      const previous=this.pending.get(item.id);
      const size=this.pendingBytes-entryBytes(previous)+entryBytes(item);
      if(size>limit || (!previous && this.pending.size>=100000))return false;
      this.pendingBytes=size;this.pending.set(item.id,item);
    }
    return true;
  }
  next(){
    if(this.offset>=this.batch.length){
      if(!this.pending.size)return null;
      this.batch=[...this.pending.values()];this.pending.clear();this.pendingBytes=0;this.offset=0;this.revision++;
    }
    const entries=[];let size=0;
    while(this.offset<this.batch.length && entries.length<128 && size<64*1024){
      const entry=this.batch[this.offset++];entries.push(entry);size+=entryBytes(entry);
    }
    const end=this.offset===this.batch.length;
    if(end){this.batch=[];this.offset=0;}
    return {type:'storage',revision:this.revision,end,entries};
  }
}
