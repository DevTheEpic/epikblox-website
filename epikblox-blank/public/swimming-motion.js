import * as T from 'three';

// Absolute poses are blended over the mixer, then restored before its next
// update. They never accumulate on Idle/Walk or rotate across a full turn.
export function createSwimmingMotion(_R,model){
 const names=['LeftShoulder','RightShoulder','LeftHip','RightHip','TorsoJoint','Neck'];
 const bones=names.map(name=>model.getObjectByName(name));
 const rest=bones.map(bone=>bone?.quaternion.clone()||new T.Quaternion());
 const saved=bones.map(()=>new T.Quaternion()),applied=bones.map(()=>false);
 const offset=new T.Quaternion(),target=new T.Quaternion(),rotation=new T.Euler();
 let blend=0,motion=0,phase=0;
 return {
  beforeAnimation(){bones.forEach((bone,i)=>{if(bone&&applied[i]){bone.quaternion.copy(saved[i]);applied[i]=false;}});},
  update(dt,swimming,speed=0,equipped=false){
   dt=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
   blend+=(Number(!!swimming)-blend)*(1-Math.exp(-dt*5));
   const moving=swimming&&Number.isFinite(speed)?T.MathUtils.clamp(speed/8,0,1):0;
   if(swimming)motion+=(moving-motion)*(1-Math.exp(-dt*4));
   // Integrate phase: changing speed must not jump to a different stroke.
   phase=(phase+dt*(2.4+motion*1.2))%(Math.PI*2);
   if(blend<.002&&!swimming){motion=0;return;}
   for(const [i,bone] of bones.entries()){
    if(!bone||equipped&&i===1)continue;
    saved[i].copy(bone.quaternion);
    const side=i%2===0?1:-1,beat=Math.sin(phase+(i===1||i===3?Math.PI:0));
    let x=0,z=0;
    if(i<2){
     x=T.MathUtils.lerp(-.25+beat*.25,-1.4+beat*.6,motion);
     z=side*T.MathUtils.lerp(.9+Math.cos(phase)*.12,.3,motion);
    }else if(i<4){x=beat*T.MathUtils.lerp(.22,.38,motion);z=side*.1;}
    else if(i===4){x=.08+motion*.4;z=Math.sin(phase)*.025*motion;}
    else{x=-motion*.3;}
    rotation.set(x,0,z);offset.setFromEuler(rotation);target.copy(rest[i]).multiply(offset);
    bone.quaternion.slerp(target,blend);applied[i]=true;
   }
  },dispose(){this.beforeAnimation();blend=motion=phase=0;}
 };
}
