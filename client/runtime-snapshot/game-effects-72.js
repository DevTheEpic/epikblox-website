import * as T from 'three';
const bursts=new Set();
function disposeBurst(mesh){if(mesh.userData.expired72)return;mesh.userData.expired72=true;mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();bursts.delete(mesh);}
export function disposeExplosions(){for(const mesh of [...bursts])disposeBurst(mesh);}

// Native glow/vortex artwork, with a lightweight EpikBlox rendering adapter.
const shieldTextures=new Map();
function useShieldTexture(name){
 let item=shieldTextures.get(name);
 if(!item){const texture=typeof document==='undefined'?new T.Texture():new T.TextureLoader().load('/assets/forcefield80/'+name+'.png');texture.colorSpace=T.SRGBColorSpace;texture.minFilter=T.LinearFilter;texture.generateMipmaps=false;item={texture,users:0};shieldTextures.set(name,item);}
 item.users++;let released=false;
 return {texture:item.texture,release(){if(released)return;released=true;if(--item.users===0){item.texture.dispose();shieldTextures.delete(name);}}};
}
export function createSpawnBubble(model,parts){
 model.updateWorldMatrix(true,true);const box=new T.Box3();for(const part of Object.values(parts))box.expandByObject(part);
 const center=box.getCenter(new T.Vector3()),height=box.getSize(new T.Vector3()).y,scale=model.getWorldScale(new T.Vector3());model.worldToLocal(center);
 const radius=Math.max(3.6,height*.66)/Math.max(.001,scale.y),time={value:0},glow=useShieldTexture('forcefield_glow_main'),vortex=useShieldTexture('forcefield_vortex_main');
 const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{time},
 vertexShader:'varying vec3 vN;varying vec3 vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}',
 fragmentShader:'varying vec3 vN;varying vec3 vV;void main(){float rim=pow(1.-abs(dot(normalize(vN),normalize(vV))),3.);gl_FragColor=vec4(.05,.12,.85,.012+rim*.12);}' });
 const mesh=new T.Mesh(new T.SphereGeometry(radius,24,16),material);mesh.position.copy(center);mesh.name='SpawnForceField2019';mesh.userData.spawnShield=true;mesh.userData.visualRevision=80;mesh.visible=false;mesh.castShadow=false;mesh.receiveShadow=false;model.add(mesh);
 const particleMaterial=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{time,radius:{value:radius},glowMap:{value:glow.texture},vortexMap:{value:vortex.texture}},
 vertexShader:`uniform float time;uniform float radius;varying vec2 vUv;varying float layer;varying float fade;void main(){vUv=uv;layer=instanceMatrix[3].x;float life=fract(time*.32+layer*.37);float angle=layer<.5?0.:time*(layer<1.5?.23:-.19)+layer*2.1;mat2 turn=mat2(cos(angle),-sin(angle),sin(angle),cos(angle));vec2 offset=turn*position.xy*radius*(layer<.5?1.06:1.+sin(time*.8+layer)*.025);vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);p.xy+=offset*length(modelViewMatrix[0].xyz);gl_Position=projectionMatrix*p;fade=layer<.5?1.:.55+.25*sin(life*6.283185);}`,
 fragmentShader:`uniform sampler2D glowMap;uniform sampler2D vortexMap;varying vec2 vUv;varying float layer;varying float fade;void main(){vec4 tex=layer<.5?texture2D(glowMap,vUv):texture2D(vortexMap,vUv);float light=max(tex.r,max(tex.g,tex.b));float alpha=tex.a*fade;if(alpha<.003)discard;vec3 color=layer<.5?tex.rgb*vec3(.3,.5,1.)*2.8:light*mix(vec3(.12,.25,1.),vec3(.78,.86,1.),pow(light,3.));gl_FragColor=vec4(color,alpha);}`});
 const particles=new T.InstancedMesh(new T.PlaneGeometry(2,2),particleMaterial,3),matrix=new T.Matrix4();for(let i=0;i<3;i++){matrix.identity();matrix.setPosition(i,0,0);particles.setMatrixAt(i,matrix);}particles.instanceMatrix.needsUpdate=true;particles.frustumCulled=false;particles.name='SpawnForceFieldVortex';particles.userData.spawnShield=true;mesh.add(particles);
 let disposed=false;return {outlines:[mesh],material,particles,update(seconds,protectedNow){if(disposed)return;mesh.visible=!!protectedNow;time.value=Number.isFinite(seconds)?seconds:0;},dispose(){if(disposed)return;disposed=true;mesh.removeFromParent();particles.geometry.dispose();particleMaterial.dispose();mesh.geometry.dispose();material.dispose();glow.release();vortex.release();}};
}
export function updateSpawnBubble(shield,time,protectedNow){shield.update(time,protectedNow);}

// Compact fire/smoke particle burst, rendered in one instanced draw call.
// No lights, secondary shadows, per-frame texture uploads or physics effects.
export function createRocketExplosion(position){
 if(bursts.size>=12)disposeBurst(bursts.values().next().value);
 const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{age:{value:0}},
 vertexShader:`uniform float age;varying vec2 vUv;varying float vSeed;
 void main(){vUv=uv;vSeed=instanceMatrix[3].w;vec3 offset=instanceMatrix[3].xyz;float burst=1.-exp(-age*13.);offset*=burst;offset.y+=age*.25;vec4 center=modelViewMatrix*vec4(offset,1.);float size=(.22+age*.2)*(1.+vSeed*.3);center.xy+=position.xy*size*length(modelViewMatrix[0].xyz);gl_Position=projectionMatrix*center;}`,
 fragmentShader:`uniform float age;varying vec2 vUv;varying float vSeed;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7))+vSeed*47.)*43758.5453);}
 float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
 void main(){vec2 p=vUv-.5;float n=noise(vUv*6.+vec2(age*.2,-age*.45));float edge=1.-smoothstep(.22,.5,length(p)+(n-.5)*.16);float alpha=edge*(1.-smoothstep(.2,1.15,age))*.82;vec3 fire=mix(vec3(1.,.2,.025),vec3(1.,.82,.28),n);vec3 color=mix(fire,vec3(.28,.27,.26)+n*.13,smoothstep(.08,.55,age));if(alpha<.015)discard;gl_FragColor=vec4(color,alpha);}`});
 const geometry=new T.PlaneGeometry(2,2),mesh=new T.InstancedMesh(geometry,material,12),m=new T.Matrix4();
 for(let i=0;i<12;i++){const a=i*2.3999632297,z=1-2*(i+.5)/12,r=Math.sqrt(1-z*z);m.identity();m.setPosition(Math.cos(a)*r*.5,z*.5,Math.sin(a)*r*.5);m.elements[15]=(i+.5)/12;mesh.setMatrixAt(i,m);}
 mesh.instanceMatrix.needsUpdate=true;mesh.frustumCulled=false;mesh.position.fromArray(position);mesh.scale.setScalar(12);mesh.userData.explosion72=true;
 bursts.add(mesh);return mesh;
}
export function updateRocketExplosion(effect,dt){
 if(effect.mesh.userData.expired72)return true;
 effect.age+=Math.max(0,Math.min(.25,dt));effect.mesh.material.uniforms.age.value=effect.age;
 if(effect.age<=1.15)return false;
 disposeBurst(effect.mesh);return true;
}
