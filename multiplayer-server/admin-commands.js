import {isAdminName} from './admin-access.js';
import {COOLDOWN_SCALE_MIN,COOLDOWN_SCALE_MAX,cooldownScaleOf} from './cooldowns.js';

export const FLING_HORIZONTAL=140;
export const FLING_VERTICAL=100;
export const BESIDE_DISTANCE=4;

const point=actor=>{const p=actor.body.translation();return [p.x,p.y,p.z];};
const rotation=actor=>{const q=actor.body.rotation();return [q.x,q.y,q.z,q.w];};
const onMap=collider=>!!collider.userData?.map;

export function positionBeside(physics,actor,distance=BESIDE_DISTANCE) {
  const p=actor.body.translation();
  const dx=Math.sin(actor.yaw),dz=Math.cos(actor.yaw);
  const wall=physics.ray({x:p.x,y:p.y+3,z:p.z},{x:dx,y:0,z:dz},distance+1,actor,onMap);
  const reach=wall?Math.max(0,wall.timeOfImpact-1):distance;
  const x=p.x+dx*reach,z=p.z+dz*reach;
  const floor=physics.ray({x,y:p.y+3,z},{x:0,y:-1,z:0},14,actor,onMap);
  return floor?[x,p.y+3-floor.timeOfImpact+0.1,z]:[p.x,p.y+0.1,p.z];
}

export function createAdminCommands({players,cooldownScales,send,isOpen,log=()=>{},record=()=>{}}) {
  let output=send;
  const result=(admin,ok,message)=>output(admin.socket,{type:'admin',op:'result',ok,message});
  const find=id=>{
    const target=typeof id==='string'?players.get(id):null;
    return target&&isOpen(target)?target:null;
  };
  const relocate=(player,position)=>{
    player.room.physics.place(player.actor,position,rotation(player.actor));
    player.actor.revision++;
  };
  const other=(admin,data)=>{
    const target=find(data.target);
    if(!target||target===admin){result(admin,false,'Pick another player.');return null;}
    return target;
  };
  const sameGame=(admin,target)=>{
    if(target.room!==admin.room){result(admin,false,target.name+' is in another game.');return false;}
    if(admin.dead||target.dead){result(admin,false,'Both players must be alive.');return false;}
    return true;
  };

  const commands=new Map([
    ['roster',admin=>{
      send(admin.socket,{type:'admin',op:'roster',players:[...players.values()].filter(isOpen).map(player=>({
        id:player.id,
        name:player.name,
        game:player.room.gameId||player.room.id,
        fly:!!player.actor.fly,
        cooldown:cooldownScaleOf(player),
        self:player===admin
      }))});
    }],
    ['fly',(admin,data)=>{
      const subject=typeof data.target==='string'&&data.target!==admin.id?find(data.target):admin;
      if(!subject){result(admin,false,'Pick a connected player.');return null;}
      const actor=subject.actor;
      const on=typeof data.on==='boolean'?data.on:!actor.fly;
      actor.fly=on;
      actor.vy=0;
      actor.stepTarget=null;
      actor.launch.x=0;
      actor.launch.z=0;
      actor.revision++;
      if(subject===admin)result(admin,true,on?'Flying on. Space goes up, Shift goes down.':'Flying off.');
      else result(admin,true,'Flying '+(on?'on':'off')+' for '+subject.name+'.');
      return subject===admin?(on?'on':'off'):subject.name+' '+(on?'on':'off');
    }],
    ['tp',(admin,data)=>{
      const target=other(admin,data);
      if(!target||!sameGame(admin,target))return null;
      relocate(admin,positionBeside(admin.room.physics,target.actor));
      result(admin,true,'Teleported to '+target.name+'.');
      return target.name;
    }],
    ['bring',(admin,data)=>{
      const target=other(admin,data);
      if(!target||!sameGame(admin,target))return null;
      relocate(target,positionBeside(admin.room.physics,admin.actor));
      result(admin,true,'Brought '+target.name+' to you.');
      return target.name;
    }],
    ['kill',(admin,data)=>{
      const target=other(admin,data);
      if(!target||!sameGame(admin,target))return null;
      target.room.combat.kill(target);
      result(admin,true,'Killed '+target.name+'.');
      return target.name;
    }],
    ['fling',(admin,data)=>{
      const target=other(admin,data);
      if(!target||!sameGame(admin,target))return null;
      const from=point(admin.actor),to=point(target.actor);
      let dx=to[0]-from[0],dz=to[2]-from[2];
      const distance=Math.hypot(dx,dz);
      if(distance<0.5){dx=Math.sin(admin.actor.yaw);dz=Math.cos(admin.actor.yaw);}
      else{dx/=distance;dz/=distance;}
      target.room.physics.launch(target.actor,{x:dx*FLING_HORIZONTAL,y:FLING_VERTICAL,z:dz*FLING_HORIZONTAL});
      target.actor.revision++;
      result(admin,true,'Flung '+target.name+'.');
      return target.name;
    }],
    ['cooldown',(admin,data)=>{
      const scale=data.scale;
      if(typeof scale!=='number'||!Number.isFinite(scale)||scale<COOLDOWN_SCALE_MIN||scale>COOLDOWN_SCALE_MAX){
        result(admin,false,'Use a multiplier from '+COOLDOWN_SCALE_MIN+' to '+COOLDOWN_SCALE_MAX+'.');
        return null;
      }
      const value=Math.round(scale*100)/100;
      let targets;
      if(data.all===true)targets=[...players.values()].filter(player=>player!==admin&&isOpen(player));
      else{const target=other(admin,data);targets=target?[target]:[];}
      if(!targets.length){
        if(data.all===true)result(admin,false,'Nobody else is connected.');
        return null;
      }
      for(const target of targets) {
        if(value===1){delete target.cooldownScale;cooldownScales.delete(target.id);}
        else{target.cooldownScale=value;cooldownScales.set(target.id,value);}
      }
      const who=targets.length===1?targets[0].name:targets.length+' players';
      result(admin,true,value===1?'Cooldown reset for '+who+'.':'Cooldown for '+who+' is now '+value+'x.');
      return who+' '+value+'x';
    }]
  ]);

  return function handle(admin,data,reply=send) {
    if(!isAdminName(admin.name)||typeof data.op!=='string'||!commands.has(data.op))return;
    output=reply;
    try {
      const detail=commands.get(data.op)(admin,data);
      if(data.op!=='roster'&&detail){
        log('[admin] '+admin.name+' '+data.op+' '+detail);
        try{record({adminId:admin.id,op:data.op,detail,gameId:admin.room.gameId||admin.room.id});}catch{}
      }
    } catch {
      result(admin,false,'That command failed.');
    } finally {
      output=send;
    }
  };
}
