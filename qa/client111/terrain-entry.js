import * as T from 'three';import {OrbitControls} from 'three/addons/controls/OrbitControls.js';import {addEpikTerrain111} from '../../client/terrain111.js';
const status=document.getElementById('status'),renderer=new T.WebGLRenderer({antialias:true});renderer.setSize(1000,650);renderer.setPixelRatio(1);document.querySelector('main').append(renderer.domElement);
const scene=new T.Scene();scene.background=new T.Color(0xa3c8ef);scene.add(new T.HemisphereLight(0xffffff,0x777777,2));const light=new T.DirectionalLight(0xffffff,2);light.position.set(20,50,10);scene.add(light);
const camera=new T.PerspectiveCamera(55,1000/650,.1,2000);camera.position.set(42,40,48);const controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,0,0);controls.update();
const t={columns:24,rows:24,cell:2,origin:[-24,-24],bottom:-8,waterLevel:0,heights:[],materials:[]};
for(let z=0;z<=24;z++)for(let x=0;x<=24;x++)t.heights.push(z>16?-4:2+Math.sin(x/5)*Math.sin(z/4)*3);
for(let z=0;z<24;z++)for(let x=0;x<24;x++)t.materials.push(x<8?'grass':x<16?'rock':'sand');
let errors=0;renderer.debug.onShaderError=()=>{errors++;status.textContent='FAIL: shader error';};
try{const view=await addEpikTerrain111(scene,t);await renderer.compileAsync(scene,camera);
 let frames=0;renderer.setAnimationLoop(()=>{view.update(1/60,camera);renderer.render(scene,camera);if(++frames===60)status.textContent=errors?'FAIL: shader error':'PASS: four supplied textures loaded; terrain and water shaders compiled.';});
 document.getElementById('under').onclick=()=>{camera.position.set(0,-2,18);controls.target.set(0,-1,0);controls.update();view.update(0,camera);status.textContent='Underwater blue: '+scene.userData.underwater106;};
 document.getElementById('above').onclick=()=>{camera.position.set(42,40,48);controls.target.set(0,0,0);controls.update();view.update(0,camera);status.textContent='Above water restored: '+!scene.userData.underwater106;};
}catch(e){status.textContent='FAIL: '+e.message;throw e;}
