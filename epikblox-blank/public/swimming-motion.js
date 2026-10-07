import * as T from 'three';

// Cosmetic pendulums use real spherical joints; the controller owns movement.
export function createSwimmingMotion(R,model){
 const names=['LeftShoulder','RightShoulder','LeftHip','RightHip'],bones=names.map(name=>model.getObjectByName(name));
 let world=null,limbs=[],blend=0,time=0,accumulator=0;
 const saved=bones.map(()=>new T.Quaternion()),applied=bones.map(()=>false),offset=new T.Quaternion(),axis=new T.Vector3();
 function create(){
  world=new R.World({x:0,y:-1.5,z:0});world.timestep=1/60;
  const anchor=world.createRigidBody(R.RigidBodyDesc.fixed());
  limbs=bones.map((bone,i)=>{
   const x=i%2===0?-1:1,y=i<2?1.6:0;
   const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y-.6,0).setLinearDamping(5).setAngularDamping(5));
   world.createCollider(R.ColliderDesc.ball(.16).setCollisionGroups(0).setDensity(1),body);
   const joint=world.createImpulseJoint(R.JointData.spherical({x,y,z:0},{x:0,y:.6,z:0}),anchor,body,true);joint.setContactsEnabled(false);
   return {body,x,y};
  });
 }
 return {
  beforeAnimation(){bones.forEach((bone,i)=>{if(bone&&applied[i]){bone.quaternion.copy(saved[i]);applied[i]=false;}});},
  update(dt,swimming,speed=0,equipped=false){
   blend+=(Number(swimming)-blend)*(1-Math.exp(-dt*5));time+=dt;
   if(blend<.002&&!swimming){if(world){world.free();world=null;limbs=[];}return;}
   if(!world)create();accumulator=Math.min(.1,accumulator+dt);
   while(accumulator>=1/60){
    accumulator-=1/60;
    for(const [i,{body,x,y}] of limbs.entries()){
     const p=body.translation(),v=body.linvel(),motion=Math.min(1,speed/11),swing=Math.sin(time*(2+motion*4)+i*Math.PI)*(.08+motion*.13),target={x:x+(i<2?(i%2?1:-1)*.22:0),y:y-.6,z:swing};
     body.applyImpulse({x:(target.x-p.x-v.x*.12)*.035,y:(target.y-p.y-v.y*.12)*.035,z:(target.z-p.z-v.z*.12)*.035},true);
    }
    world.step();
   }
   for(const [i,bone] of bones.entries()){
    if(!bone||equipped&&i===1)continue;
    const {body,x,y}=limbs[i],p=body.translation();saved[i].copy(bone.quaternion);
    axis.set(p.z,0,-(p.x-x));const angle=Math.min(.32,axis.length()*1.3)*blend;
    if(angle>.0001){axis.normalize();offset.setFromAxisAngle(axis,angle);bone.quaternion.multiply(offset);}
    applied[i]=true;
   }
  },dispose(){this.beforeAnimation();world?.free();world=null;limbs=[];}
 };
}
