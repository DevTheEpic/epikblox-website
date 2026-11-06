// Wave equation/fog derivation: pinned revival Water.cpp + smoothwater.hlsl.
// Height, speed, colour and transparency below are EpikBlox design settings.
export const WATER106=Object.freeze({height:.6,speed:12,transparency:.42,color:0x237fae,shoreFade:3,hysteresis:.08});
export const waveFrequency106=2*Math.PI/(85*Math.sqrt(WATER106.height));
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
export function waterDisplacement106(x,z,time,depth){
 const f=waveFrequency106,phase=time*WATER106.speed*f;
 return (Math.sin((z-x)*f-phase)+Math.sin((z+x)*f+phase))*WATER106.height*smooth(depth/WATER106.shoreFade);
}
export function isUnderwater106(p,t,time,depth,previous=false){
 if(depth<=0)return false;
 const surface=t.waterLevel+.025+waterDisplacement106(p.x,p.z,time,depth);
 return p.y<surface+(previous?WATER106.hysteresis:-WATER106.hysteresis);
}
