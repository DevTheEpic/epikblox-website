import * as T from 'three';

export const profilePhase=t=>({
 turn:T.MathUtils.smoothstep(t,.25,6.5),
 red:T.MathUtils.smoothstep(t,1.2,5.8),
 pressure:T.MathUtils.smoothstep(t,8.2,12.8),
 stretch:T.MathUtils.smoothstep(t,8.8,13.9),
 dark:T.MathUtils.smoothstep(t,1.8,7),
 black:T.MathUtils.smoothstep(t,14,14.35)
});

export function createProfileRig(basis){
 const root=new T.Group();root.add(basis);
 const rest=new Map(),meshes=[];
 basis.traverse(object=>{
  if(object.isBone)rest.set(object.name,{bone:object,p:object.position.clone(),q:object.quaternion.clone()});
  if(object.isMesh){meshes.push(object);object.frustumCulled=false;}
 });
 const position=basis.position.clone(),point=new T.Vector3();
 const endpoints=['Bone007_end','Bone015_end'].map(name=>basis.getObjectByName(name)).filter(Boolean);
 root.updateMatrixWorld(true);
 const lowest=()=>Math.min(...endpoints.map(bone=>root.worldToLocal(bone.getWorldPosition(point)).y));
 const base=endpoints.length?lowest():0;
 const name=i=>i===0?'Bone':'Bone'+String(i).padStart(3,'0');
 function adjust(i,length,x,y,z){
  const item=rest.get(name(i));if(!item)return;
  item.bone.position.y=item.p.y*length;
  item.bone.rotateX(x);item.bone.rotateY(y);item.bone.rotateZ(z);
 }
 return {root,
  focus(target){return (rest.get('Bone017')?.bone||root).getWorldPosition(target);},
  update(t){
   const f=profilePhase(t).stretch,late=T.MathUtils.smoothstep(t,11.4,13.9);
   for(const {bone,p,q} of rest.values()){bone.position.copy(p);bone.quaternion.copy(q);}
   basis.position.copy(position);
   for(const [indices,side] of [[[0,1,2,3,4,5,6,7],-1],[[8,9,10,11,12,13,14,15],1]]){
    indices.forEach((index,j)=>adjust(index,j?1+f*(8+j*.14):1,f*.14*Math.sin(t*.8+j),f*.1*Math.cos(j),side*f*(j===0?.28:.1*Math.sin(j*1.2+t))));
   }
   adjust(16,1+f*.7,f*.3,f*.45,-f*.24);
   adjust(17,1+f*5,-f*.32,f*.5,f*.35);
   for(const [indices,side] of [[[19,20,21,22,23,24,25,26,27,28,40],-1],[[18,29,30,31,32,33,34,35,36,37,38,39],1]]){
    indices.forEach((index,j)=>{
     const wave=Math.sin(t*(1.2+late*.5)-j*.72+side*1.4);
     adjust(index,j?1+f*(9+j*.65):1,f*(.25+wave*.45),side*f*(.24+Math.cos(t-j*.5)*.35),side*f*(j===0?1.55:.48*wave));
    });
   }
   for(const [j,index] of [41,42,43,44].entries())adjust(index,1+f*(5+j),f*(j%2?-.6:.4),f*(.7+j*.2),f*(j%2?.65:-.8));
   root.updateMatrixWorld(true);
   if(endpoints.length){basis.position.y+=base-lowest();root.updateMatrixWorld(true);}
   for(const mesh of meshes)mesh.skeleton?.update();
  },
  dispose(){root.removeFromParent();const materials=new Set();for(const mesh of meshes){mesh.geometry.dispose();mesh.skeleton?.dispose();for(const m of [].concat(mesh.material))materials.add(m);}for(const material of materials)material.dispose();}
 };
}

export function createProfileSky(original){
 const uniforms={original:{value:original},amount:{value:0}};
 const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,depthTest:false,uniforms,
  vertexShader:'varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`uniform samplerCube original;uniform float amount;varying vec3 direction;
   void main(){vec3 d=normalize(direction);vec3 old=textureCube(original,vec3(-d.x,d.y,d.z)).rgb;
    float level=dot(old,vec3(.213,.715,.072));
    vec3 overlay=vec3(.032+level*.09,.0005+level*.001,.002+level*.003);
    gl_FragColor=vec4(mix(old,overlay,amount),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`});
 const geometry=new T.SphereGeometry(300,16,12),mesh=new T.Mesh(geometry,material),scene=new T.Scene();scene.add(mesh);
 return {scene,update(t,camera){mesh.position.copy(camera.position);uniforms.amount.value=profilePhase(t).red;},dispose(){geometry.dispose();material.dispose();}};
}

export function createSurfaceProfile(scene){
 const objects=new Map(),materials=new Map(),hidden=new Map(),target=new T.Color(0x030103);let nextScan=0;
 function copy(original){
  if(!materials.has(original))materials.set(original,{original,material:original.clone(),color:original.color?.clone(),emissive:original.emissive?.clone(),env:original.envMapIntensity});
  return materials.get(original).material;
 }
 function scan(){scene.traverse(object=>{
  if(object.type==='Lensflare'){if(!hidden.has(object))hidden.set(object,object.visible);object.visible=false;return;}
  if(!object.material||objects.has(object))return;
  objects.set(object,object.material);object.material=Array.isArray(object.material)?object.material.map(copy):copy(object.material);
 });}
 scan();
 return {update(t){
  if(t>=nextScan){scan();nextScan=t+.25;}
  const f=profilePhase(t).dark;
  for(const item of materials.values()){
   if(item.color)item.material.color.copy(item.color).lerp(target,f*.994);
   if(item.emissive)item.material.emissive.copy(item.emissive).multiplyScalar(1-f);
   if(item.env!==undefined)item.material.envMapIntensity=item.env*(1-f);
  }
 },dispose(){for(const [object,visible] of hidden)object.visible=visible;for(const [object,material] of objects)object.material=material;for(const {material} of materials.values())material.dispose();hidden.clear();objects.clear();materials.clear();}};
}

export function createProfileEnvelope(context,volume=1){
 const sources=[],nodes=[];const connect=(node,to)=>{node.connect(to);nodes.push(node);return node;};
 const output=context.createGain(),limiter=context.createDynamicsCompressor();
 limiter.threshold.value=-18;limiter.knee.value=10;limiter.ratio.value=12;limiter.attack.value=.006;limiter.release.value=.18;
 output.gain.value=Math.max(0,Math.min(1,volume))*.22;connect(output,limiter);connect(limiter,context.destination);
 function tone(frequency){const node=context.createOscillator(),level=context.createGain();node.type='sine';node.frequency.value=frequency;level.gain.value=0;connect(node,level);connect(level,output);sources.push(node);node.start();return {node,level};}
 const a=tone(43),b=tone(47);
 const buffer=context.createBuffer(1,context.sampleRate*2,context.sampleRate),samples=buffer.getChannelData(0);
 let seed=191;for(let i=0;i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;samples[i]=(seed/4294967296*2-1)*.5;}
 const noise=context.createBufferSource(),filter=context.createBiquadFilter(),level=context.createGain();
 noise.buffer=buffer;noise.loop=true;filter.type='lowpass';filter.frequency.value=180;level.gain.value=0;connect(noise,filter);connect(filter,level);connect(level,output);sources.push(noise);noise.start();
 let disposed=false;
 return {update(t){if(disposed)return;const at=context.currentTime,f=profilePhase(t),fade=1-f.black;
   a.level.gain.setTargetAtTime(.28*f.pressure*fade,at,.09);b.level.gain.setTargetAtTime(.15*f.pressure*fade,at,.09);
   filter.frequency.setTargetAtTime(180+200*f.pressure,at,.1);level.gain.setTargetAtTime(.17*f.pressure*fade,at,.08);
  },dispose(){if(disposed)return;disposed=true;for(const source of sources){try{source.stop();}catch{}}for(const node of nodes)node.disconnect();}};
}
