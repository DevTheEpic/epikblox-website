import * as T from 'three';

// The controller owns buoyancy. Spherical joints add small secondary motion
// to the visible treading and swimming poses, without pushing the character.
export function createSwimmingMotion(R,model){
 const names=['LeftShoulder','RightShoulder','LeftHip','RightHip','TorsoJoint','Neck'];
 const bones=names.map(name=>model.getObjectByName(name));
 const saved=bones.map(()=>new T.Quaternion()),positions=bones.map(()=>new T.Vector3()),applied=bones.map(()=>false);
 const offset=new T.Quaternion(),rotation=new T.Euler(),identity=new T.Quaternion();
 let world=null,limbs=[],blend=0,motion=0,time=0,accumulator=0;
 function create(){
  world=new R.World({x:0,y:-1.5,z:0});world.timestep=1/60;
  const anchor=world.createRigidBody(R.RigidBodyDesc.fixed());
  limbs=bones.slice(0,4).map((bone,i)=>{
   const x=i%2===0?1:-1,y=i<2?1.6:0;
   const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y-.6,0).setLinearDamping(5).setAngularDamping(5));
   world.createCollider(R.ColliderDesc.ball(.16).setCollisionGroups(0).setDensity(1),body);
   const joint=world.createImpulseJoint(R.JointData.spherical({x,y,z:0},{x:0,y:.6,z:0}),anchor,body,true);joint.setContactsEnabled(false);
   return {body,x,y};
  });
 }
 return {
  beforeAnimation(){bones.forEach((bone,i)=>{if(bone&&applied[i]){bone.quaternion.copy(saved[i]);bone.position.copy(positions[i]);applied[i]=false;}});},
  update(dt,swimming,speed=0,equipped=false){
   dt=Math.max(0,Math.min(.1,dt));
   blend+=(Number(swimming)-blend)*(1-Math.exp(-dt*5));
   motion+=(Math.min(1,Math.max(0,speed)/8)-motion)*(1-Math.exp(-dt*4));time+=dt;
   if(blend<.002&&!swimming){if(world){world.free();world=null;limbs=[];}return;}
   if(!world)create();accumulator=Math.min(.1,accumulator+dt);
   const phase=time*(2.4+motion*1.8);
   while(accumulator>=1/60){
    accumulator-=1/60;
    for(const [i,{body,x,y}] of limbs.entries()){
     const p=body.translation(),v=body.linvel(),swing=Math.sin(phase+i*Math.PI)*(.1+motion*.18);
     body.applyImpulse({x:(x-p.x-v.x*.12)*.035,y:(y-.6-p.y-v.y*.12)*.035,z:(swing-p.z-v.z*.12)*.035},true);
    }
    world.step();
   }
   for(const [i,bone] of bones.entries()){
    if(!bone||equipped&&i===1)continue;
    saved[i].copy(bone.quaternion);positions[i].copy(bone.position);
    const side=i%2===0?1:-1,beat=Math.sin(phase+(i===1||i===3?Math.PI:0));
    let x=0,z=0;
    if(i<2){
     const tread=-.25+beat*.3,stroke=2.8+beat*1.1;
     x=T.MathUtils.lerp(tread,stroke,motion)+(limbs[i].body.translation().z)*.12;
     z=-side*T.MathUtils.lerp(1.05+Math.cos(phase)*.15,.25,motion);
    }else if(i<4){x=beat*T.MathUtils.lerp(.3,.55,motion);z=-side*.12*(1-motion);}
    else if(i===4){x=.1+motion*1.12;z=Math.sin(phase)*.035*motion;}
    else{x=-motion*.3;}
    rotation.set(x,0,z);offset.setFromEuler(rotation).slerp(identity,1-blend);
    bone.quaternion.multiply(offset);
    if(i===4)bone.position.y+=Math.sin(phase)*.07*blend;
    applied[i]=true;
   }
  },dispose(){this.beforeAnimation();world?.free();world=null;limbs=[];}
 };
}
