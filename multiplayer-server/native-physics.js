import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Physics,STEP} from './physics.js';
import {nativePlaceXML} from './native-place.js';
import {SharedStorage} from './shared-storage.js';

const xyz=values=>({x:values[0],y:values[1],z:values[2]});
const wire=values=>values.map(value=>{
  if(!Number.isFinite(value))throw Error('Invalid native room coordinate.');
  return String(value);
}).join(' ');

export class NativePhysics extends Physics {
  constructor(R,map,executable,serverScene) {
    super(R,map,{authoritative:false,hitboxes:true});
    this.executable=executable;
    this.serverScene=serverScene;
    this.handles=new Map();
    this.sequence=0;
    this.tickId=0;
    this.storage=new SharedStorage();
    this.blasts=new Map();
    this.toolIds=new Set((serverScene?.objects??[]).filter(item=>item.class==='Tool').map(item=>item.id));
    this.blastId=0;
    this.engine='openrbx-2007';
    this.parts.extraLimit=2048;
    this.mirror=false;
    this.applyPart=this.parts.setKinematic.bind(this.parts);
    this.hidePart=this.parts.hide.bind(this.parts);
    this.parts.setKinematic=(id,p,q=this.map.parts[id].q)=>{
      this.applyPart(id,p,q);
      if(!this.mirror)this.send('PART '+id+' '+wire([...p,...q]));
    };
    this.parts.hide=id=>{
      this.hidePart(id);
      if(!this.mirror)this.send('HIDE '+id);
    };
  }

  async open() {
    if(!this.starting)this.starting=this.start();
    return this.starting;
  }

  async start() {
    this.directory=await mkdtemp(path.join(this.executable.rooms || tmpdir(),'epikblox-room-'));
    try{
      const file=path.join(this.directory,'game.epik');
      await writeFile(file,nativePlaceXML(this.map,this.serverScene),{flag:'wx',mode:0o600});
      const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
        ['SYSTEMROOT','WINDIR','COMSPEC','PATH','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','PROCESSOR_ARCHITECTURE'].includes(key.toUpperCase())));
      this.child=typeof this.executable==='string'
        ? spawn(this.executable,['--native-room',file],{cwd:path.dirname(this.executable),env,windowsHide:true,stdio:['pipe','pipe','ignore']})
        : this.executable.start(file);
      let hostError='';
      this.child.stderr?.on('data',chunk=>{hostError=(hostError+String(chunk)).slice(-2000);});
      this.child.stdin.on('error',error=>this.fail(error));
      let buffer='';
      this.child.stdout.setEncoding('utf8').on('data',chunk=>{
        try{
          buffer+=chunk;
          let newline;
          while((newline=buffer.indexOf('\n'))!==-1){
            const line=buffer.slice(0,newline).trimEnd();buffer=buffer.slice(newline+1);
            if(line.startsWith('@'))this.receive(line);
          }
          if(buffer.length>(buffer.startsWith('@S ')?525000:8192))throw Error('Invalid native room response.');
        }catch(error){this.fail(error);}
      });
      await new Promise((resolve,reject)=>{
        this.ready=resolve;this.rejectStart=reject;
        this.deadline=setTimeout(()=>this.fail(Error('Native room did not start.')),30000).unref();
        this.child.once('error',error=>this.fail(error));
        this.child.once('exit',(code,signal)=>{
          if(!this.closing)this.fail(Error('Native room closed ('+(signal||code)+'). '+hostError.trim()));
        });
      });
    }catch(error){this.closeHost();throw error;}
  }

  fail(error) {
    if(this.failed || this.closing)return;
    this.failed=error;
    this.rejectStart?.(error);
    this.rejectStep?.(error);
    this.closeHost();
  }

  closeHost() {
    this.closing=true;
    clearTimeout(this.deadline);
    const child=this.child,dir=this.directory;
    if(!child || child.exitCode!==null){if(dir)void rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{});return;}
    child.once('exit',()=>{if(dir)void rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{});});
    child.stdin.end();
    const kill=setTimeout(()=>{if(child.exitCode===null)child.kill();},1500).unref();
    child.once('exit',()=>clearTimeout(kill));
  }

  send(message) {
    if(this.failed)throw this.failed;
    if(this.child && !this.closing) {
      if(this.child.stdin.writableLength>2*1024*1024)throw Error('Native room command backlog exceeded.');
      this.child.stdin.write(message+'\n');
    }
  }

  add(id,position=this.spawn(),proxy=false,identity={}) {
    const a=super.add(id,position,proxy);
    a.nativeId=++this.sequence;
    this.handles.set(a.nativeId,a);
    const name=/^[A-Za-z0-9_]{1,32}$/.test(identity.name)?identity.name:'Guest'+a.nativeId;
    const userId=Number.isSafeInteger(identity.playerId)?Math.min(identity.playerId,2147483647):0;
    this.send('JOIN '+a.nativeId+' '+userId+' '+name+' '+wire(position));
    return a;
  }

  remove(id) {
    const a=this.players.get(id);
    if(a){if(!this.failed && !this.closing)this.send('LEAVE '+a.nativeId);this.handles.delete(a.nativeId);}
    super.remove(id);
  }

  place(a,position,q) {
    super.place(a,position,q);
    a.deathPose=null;
    a.heldTool=null;
    this.send('SPAWN '+a.nativeId+' '+wire(position));
  }

  launch(a,v) {
    super.launch(a,v);
    this.send('VELOCITY '+a.nativeId+' '+wire([v.x||0,v.y||0,v.z||0]));
  }

  useTool(player,{op,tool}) {
    if(player.dead || player.accountPaused || !['equip','down','up'].includes(op))return;
    if(!this.toolIds.has(tool) && !(op==='equip' && tool==='-'))return;
    if(op==='down' && this.time<(player.nextNativeUse??0))return;
    if(op==='down')player.nextNativeUse=this.time+.08;
    this.send('TOOL '+player.actor.nativeId+' '+op+' '+tool);
  }

  explode(p,radius,projectile) {
    const id=++this.blastId;
    this.blasts.set(id,{projectile:projectile.id,owner:projectile.owner});
    this.send('BLAST '+id+' '+wire([...p,radius]));
  }

  receive(line) {
    const [op,idText,...fields]=line.split(' ');
    if(op==='@S'){
      if(fields.length!==3)throw Error('Invalid native storage record.');
      this.storage.record(idText,...fields);return;
    }
    if(op==='@READY') {
      if(idText!=='openrbx-2007'||fields[0]!=='1')throw Error('Incompatible native room.');
      clearTimeout(this.deadline);this.ready?.();this.ready=null;this.rejectStart=null;return;
    }
    if(op==='@ERROR')throw Error(line.slice(7,507));
    const id=Number(idText);
    if(op==='@H'){
      const actor=this.handles.get(id);
      if(actor && fields.length===1)actor.heldTool=this.toolIds.has(fields[0])?fields[0]:null;
      return;
    }
    if(op==='@D'){
      const key=fields.pop();
      if(!Number.isSafeInteger(id) || id<0 || id>=this.parts.originalLength+2048 ||
          !/^(?:[0-9a-f]{2}){1,200}$/.test(key))throw Error('Invalid native part definition.');
      const data=fields.map(Number);
      if(data.length!==15 || !data.every(Number.isFinite))throw Error('Invalid native part geometry.');
      const [shape,solid,anchored,alpha,color]=data;
      const existing=this.map.parts[id]||{};
      const definition={...existing,name:Buffer.from(key,'hex').toString('utf8').slice(0,120),shape:shape===2?3:shape,solid:!!solid,anchored:!!anchored,alpha,
        color:'#'+Math.max(0,Math.min(0xffffff,color)).toString(16).padStart(6,'0'),s:data.slice(5,8),p:data.slice(8,11),q:data.slice(11)};
      this.map.parts[id]=definition;
      this.parts.restore(id);
      const update={id,definition,p:definition.p,q:definition.q,gone:false};
      this.parts.changed.set(id,update);this.parts.dirty.add(id);
      return;
    }
    const v=fields.map(Number);
    if(!Number.isSafeInteger(id)||v.some(n=>!Number.isFinite(n)))throw Error('Invalid native physics snapshot.');
    if(op==='@R'){
      const actor=this.handles.get(id);
      if(actor && v.length===42 && v.every((n,i)=>Math.abs(n)<(i%7<3?100000:1.001)))
        actor.deathPose=v.map((n,i)=>Number(n.toFixed(i%7<3?3:4)));
      return;
    }
    if(op==='@A' && (v.length===9||v.length===13)) {
      const a=this.handles.get(id);if(!a)return;
      if(v.length===13)a.jointAngles=v.slice(9,13);
      const grounded=!!v[8],priorY=a.velocity.y;
      a.velocity=xyz(v.slice(3,6));a.vy=v[4];a.yaw=v[6];a.grounded=grounded;
      a.speed=Math.hypot(v[3],v[5]);a.time+=STEP;
      a.state=a.dead?'Dead':!grounded?(a.vy>0?'Jump':'Fall'):a.speed>.5?'Walk':'Idle';
      if(grounded && priorY < -35)this.events.push({id:a.id,name:'fall'});
      if(!grounded && a.vy>15 && priorY<3)this.events.push({id:a.id,name:'jump'});
      if(v[1]<-240 && !a.voidSent){this.events.push({id:a.id,name:'void'});a.voidSent=true;}
      const p=xyz(v),q={x:0,y:Math.sin(a.yaw/2),z:0,w:Math.cos(a.yaw/2)};
      a.body.setTranslation(p,true);a.body.setNextKinematicTranslation(p);
      a.body.setRotation(q,true);a.body.setNextKinematicRotation(q);
      this.onHealth?.(a,v[7],this.lastBlast?.owner);
    }else if(op==='@P'&&v.length===7){
      if(!this.map.parts[id])return;
      this.mirror=true;try{this.parts.apply([{id,p:v.slice(0,3),q:v.slice(3)}]);}finally{this.mirror=false;}
    }else if(op==='@G' && !v.length){
      this.mirror=true;try{this.parts.hide(id);}finally{this.mirror=false;}
    }else if(op==='@E' && v.length===4){
      const shot=this.blasts.get(id);if(!shot)return;
      this.blasts.delete(id);this.lastBlast=shot;
      this.onBlast?.({p:v.slice(0,3),radius:v[3],projectile:shot.projectile});
    }else if(op==='@T' && !v.length && id===this.tickId){
      this.world.propagateModifiedBodyPositionsToColliders();
      this.world.step();
      this.lastBlast=null;this.time+=STEP;
      clearTimeout(this.deadline);this.resolveStep?.();this.resolveStep=this.rejectStep=null;
    }
  }

  stepNative() {
    this.events.length=0;
    for(const a of this.players.values()){
      const {x,z,j}=a.input;
      this.send('MOVE '+a.nativeId+' '+wire([a.dead?0:x,a.dead?0:z,Number(!a.dead&&j)]));
    }
    return new Promise((resolve,reject)=>{
      this.resolveStep=resolve;this.rejectStep=reject;
      this.deadline=setTimeout(()=>this.fail(Error('Native simulation stopped responding.')),5000).unref();
      this.send('T '+ ++this.tickId);
    });
  }

  dispose() {this.closeHost();super.dispose();}
}
