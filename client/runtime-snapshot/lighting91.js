import * as T from '/vendor/three/build/three.module.js';
// Screen-space sun scattering uses a geometry occlusion pass, not a fixed overlay.
export function createLighting91(renderer,scene,camera,sunDirection){
 const fill=new T.HemisphereLight(0xb5d5ff,0x8b7656,0);fill.name='Quality91SkyFill';scene.add(fill);
 const sunlight=[];scene.traverse(o=>{if(o.isDirectionalLight&&o.castShadow)sunlight.push(o);});
 let lastLevel=0,mask=null,quad=null,black=null,screen=null,ortho=null,disposed=false;
 const point=new T.Vector3(),forward=new T.Vector3(),drawSize=new T.Vector2(),clearColor=new T.Color();
 function allocate(){
  if(mask)return;mask=new T.WebGLRenderTarget(256,256,{depthBuffer:true,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
  black=new T.MeshBasicMaterial({color:0,side:T.DoubleSide});
  const material=new T.ShaderMaterial({depthTest:false,depthWrite:false,transparent:true,blending:T.AdditiveBlending,toneMapped:false,uniforms:{occlusion:{value:mask.texture},sun:{value:new T.Vector2()},aspect:{value:1},steps:{value:48},strength:{value:.5}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:`varying vec2 vUv;uniform sampler2D occlusion;uniform vec2 sun;uniform float aspect;uniform float steps;uniform float strength;
void main(){vec2 p=vUv,delta=(vUv-sun)*.97/steps;float sum=0.,fade=1.;for(int i=0;i<48;i++){if(float(i)>=steps)break;p-=delta;vec2 d=(p-sun)*vec2(aspect,1.);float disc=exp(-dot(d,d)*650.);sum+=texture2D(occlusion,clamp(p,0.,1.)).r*disc*fade;fade*=.974;}gl_FragColor=vec4(vec3(1.,.88,.67)*sum/steps*strength,1.);}`});
  quad=new T.Mesh(new T.PlaneGeometry(2,2),material);quad.frustumCulled=false;screen=new T.Scene();screen.add(quad);ortho=new T.OrthographicCamera(-1,1,1,-1,0,1);
 }
 function release(){mask?.dispose();black?.dispose();quad?.geometry.dispose();quad?.material.dispose();mask=black=quad=screen=ortho=null;}
 return {update(profile,daylight,sky){
  if(disposed)return;
  if(lastLevel!==profile.level){lastLevel=profile.level;renderer.toneMapping=profile.advancedLighting?T.ACESFilmicToneMapping:T.NoToneMapping;renderer.toneMappingExposure=profile.advancedLighting?1.16:1;renderer.domElement.style.filter=profile.advancedLighting?'none':'brightness(1.25)';if(!profile.sunRays)release();}
  fill.intensity=profile.advancedLighting?(.12+.36*daylight):0;
  for(const light of sunlight){light.shadow.intensity=profile.advancedLighting?.78:.7;if(profile.advancedLighting&&sunDirection.y>0)light.color.setRGB(1,.92+.08*daylight,.78+.22*daylight);}
  if(sky?.flare)sky.flare.visible=profile.level>=7&&sunDirection.y>-.05;
 },render(profile){
  if(disposed||!profile.sunRays||sunDirection.y<=.02)return;
  camera.getWorldDirection(forward);if(forward.dot(sunDirection)<=0)return;
  point.copy(camera.position).addScaledVector(sunDirection,100).project(camera);if(Math.abs(point.x)>1.8||Math.abs(point.y)>1.8)return;
  allocate();renderer.getDrawingBufferSize(drawSize);const size=profile.level===10?512:320,ratio=Math.min(1,size/Math.max(drawSize.x,drawSize.y)),width=Math.max(64,Math.round(drawSize.x*ratio)),height=Math.max(64,Math.round(drawSize.y*ratio));if(mask.width!==width||mask.height!==height)mask.setSize(width,height);
  const target=renderer.getRenderTarget(),auto=renderer.autoClear,bg=scene.background,override=scene.overrideMaterial,before=scene.onBeforeRender,shadow=renderer.shadowMap.enabled,shadowUpdate=renderer.shadowMap.needsUpdate,xr=renderer.xr.enabled,alpha=renderer.getClearAlpha();renderer.getClearColor(clearColor);const hidden=[];
  scene.traverse(o=>{if(o.visible&&(o.name==='Water'||o.isSprite||o.type==='Lensflare')){hidden.push(o);o.visible=false;}});
  try{scene.background=null;scene.overrideMaterial=black;scene.onBeforeRender=()=>{};renderer.shadowMap.enabled=false;renderer.xr.enabled=false;renderer.setRenderTarget(mask);renderer.autoClear=true;renderer.setClearColor(0xffffff,1);renderer.render(scene,camera);}
  finally{scene.background=bg;scene.overrideMaterial=override;scene.onBeforeRender=before;for(const o of hidden)o.visible=true;renderer.shadowMap.enabled=shadow;renderer.shadowMap.needsUpdate=shadowUpdate;renderer.xr.enabled=xr;renderer.setRenderTarget(target);renderer.setClearColor(clearColor,alpha);renderer.autoClear=auto;}
  const u=quad.material.uniforms;u.sun.value.set(point.x*.5+.5,point.y*.5+.5);u.aspect.value=drawSize.x/drawSize.y;u.steps.value=profile.raySamples;u.strength.value=profile.level===10?1.15:.65;
  renderer.autoClear=false;try{renderer.render(screen,ortho);}finally{renderer.autoClear=auto;}
 },get allocated(){return !!mask;},dispose(){disposed=true;release();fill.removeFromParent();}};
}
