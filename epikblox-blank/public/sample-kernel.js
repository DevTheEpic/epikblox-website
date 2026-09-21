import * as T from 'three';

export const samplePhase=seconds=>({
 turn:T.MathUtils.smoothstep(seconds,.25,6.5),
 red:T.MathUtils.smoothstep(seconds,2,7.5),
 pressure:T.MathUtils.smoothstep(seconds,8.2,12.8),
 stretch:T.MathUtils.smoothstep(seconds,10,14),
 dark:T.MathUtils.smoothstep(seconds,9.5,14.1),
 black:T.MathUtils.smoothstep(seconds,14,14.35)
});

export function createSampleRig(){
 const root=new T.Group(),body=new T.Group();root.add(body);
 const material=new T.MeshBasicMaterial({color:0x050203}),geometries=[];
 function part(w,h,d,x,y,z=0){
  const geometry=new T.BoxGeometry(w,h,d);geometries.push(geometry);
  const mesh=new T.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.castShadow=true;body.add(mesh);return mesh;
 }
 const legs=[part(.55,4.4,.65,-.58,2.2),part(.55,4.4,.65,.58,2.2)];
 const torso=part(1.7,2.8,.8,0,5.7);
 const arms=[part(.42,5.1,.5,-1.18,4.35),part(.42,5.1,.5,1.18,4.35)];
 const geometry=new T.CylinderGeometry(.64,.55,1.8,10);geometries.push(geometry);
 const head=new T.Mesh(geometry,material);head.position.y=8.05;body.add(head);
 const rim=new T.Mesh(new T.CylinderGeometry(.66,.57,1.83,10),new T.MeshBasicMaterial({color:0x280509,side:T.BackSide}));
 geometries.push(rim.geometry);head.add(rim);
 const shadow=new T.Mesh(new T.CircleGeometry(2.6,20),new T.MeshBasicMaterial({color:0x050003,transparent:true,opacity:.45,depthWrite:false}));
 geometries.push(shadow.geometry);shadow.rotation.x=-Math.PI/2;shadow.position.y=.015;root.add(shadow);
 return {root,
  update(t){const f=samplePhase(t).stretch;
   torso.scale.set(1+f*.45,1+f*3.5,1);torso.position.y=5.7+f*6;
   head.position.y=8.05+f*19;head.scale.set(1-f*.4,1+f*4.5,1-f*.2);head.rotation.z=Math.sin(t*.7)*.025+f*.23;
   arms.forEach((arm,i)=>{arm.scale.set(1+f*.3,1+f*5.5,1);arm.position.y=4.35+f*5;arm.position.x=(i?1:-1)*(1.18+f*1.6);arm.rotation.z=(i?1:-1)*f*.18;});
   legs.forEach((leg,i)=>{leg.scale.y=1+f*2.2;leg.position.y=2.2+f*4.8;leg.rotation.z=(i?1:-1)*f*.035;});
   body.rotation.z=Math.sin(t*.55)*.006+f*Math.sin(t*1.3)*.017;
  },
  dispose(){root.removeFromParent();for(const g of geometries)g.dispose();material.dispose();rim.material.dispose();shadow.material.dispose();}
 };
}

export function createSampleSky(original){
 const uniforms={original:{value:original},amount:{value:0},time:{value:0}};
 const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,depthTest:false,uniforms,
  vertexShader:'varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`uniform samplerCube original;uniform float amount;uniform float time;varying vec3 direction;
   float hash(vec3 p){p=fract(p*.3183099+vec3(.1,.2,.3));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
   float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
   void main(){vec3 d=normalize(direction),p=d*5.+vec3(time*.035,0,time*.018);float n=0.;float weight=.55;
    for(int i=0;i<5;i++){n+=noise(p)*weight;p=p*2.06+vec3(.7,1.2,.2);weight*=.5;}
    float cloud=smoothstep(.27,.78,n);vec3 red=mix(vec3(.018,.001,.006),vec3(.66,.012,.018),cloud);
    red+=vec3(.095,.002,0.)*pow(1.-abs(d.y),3.);vec3 old=textureCube(original,vec3(-d.x,d.y,d.z)).rgb;
    gl_FragColor=vec4(mix(old,red,amount),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`});
 const geometry=new T.SphereGeometry(300,16,12),mesh=new T.Mesh(geometry,material),scene=new T.Scene();scene.add(mesh);
 return {scene,update(t,camera){mesh.position.copy(camera.position);uniforms.time.value=t;uniforms.amount.value=samplePhase(t).red;},dispose(){geometry.dispose();material.dispose();}};
}

// These tones are synthesized locally; no video soundtrack is bundled.
export function createSampleEnvelope(context,volume=1){
 const sources=[],nodes=[];const connect=(node,to)=>{node.connect(to);nodes.push(node);return node;};
 const output=context.createGain(),limiter=context.createDynamicsCompressor();
 limiter.threshold.value=-18;limiter.knee.value=10;limiter.ratio.value=12;limiter.attack.value=.006;limiter.release.value=.18;
 output.gain.value=Math.max(0,Math.min(1,volume))*.24;connect(output,limiter);connect(limiter,context.destination);
 const beginning=context.currentTime;
 function tone(type,frequency,gain){const node=context.createOscillator(),level=context.createGain();node.type=type;node.frequency.value=frequency;level.gain.value=gain;connect(node,level);connect(level,output);sources.push(node);node.start();return {node,level};}
 const whistle=tone('sine',920,0),overtone=tone('sine',1843,0),drone=tone('triangle',47,0),beat=tone('sine',51,0);
 const buffer=context.createBuffer(1,context.sampleRate*2,context.sampleRate),samples=buffer.getChannelData(0);
 let seed=191;for(let i=0;i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;samples[i]=(seed/4294967296*2-1)*.6;}
 const noise=context.createBufferSource(),filter=context.createBiquadFilter(),noiseLevel=context.createGain();
 noise.buffer=buffer;noise.loop=true;filter.type='lowpass';filter.frequency.value=650;noiseLevel.gain.value=0;connect(noise,filter);connect(filter,noiseLevel);connect(noiseLevel,output);sources.push(noise);noise.start();
 let disposed=false;
 return {update(t){if(disposed)return;const at=context.currentTime,f=samplePhase(t),pulse=Math.pow(Math.max(0,Math.sin(t*2.2)),2),fade=1-f.black;
   whistle.node.frequency.setTargetAtTime(920+Math.sin(t*.8)*65+f.pressure*Math.sin(t*15)*115,at,.045);
   whistle.level.gain.setTargetAtTime((.035+.18*pulse+.15*f.pressure)*fade,at,.045);
   overtone.node.frequency.setTargetAtTime(1843+f.pressure*175+Math.sin(t*9)*8,at,.035);
   overtone.level.gain.setTargetAtTime(.085*f.pressure*fade,at,.045);
   drone.level.gain.setTargetAtTime(.35*f.pressure*fade,at,.06);beat.level.gain.setTargetAtTime(.19*f.pressure*fade,at,.06);
   filter.frequency.setTargetAtTime(650+2100*f.pressure,at,.07);noiseLevel.gain.setTargetAtTime(.24*f.pressure*fade,at,.045);
  },dispose(){if(disposed)return;disposed=true;for(const source of sources){try{source.stop();}catch{}}for(const node of nodes)node.disconnect();},startedAt:beginning};
}
