import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {installCharacterShadows} from '../epikblox-blank/public/character-shadows.js';
import {createWorldColors} from '../epikblox-blank/public/world-colors.js';

function mesh(material=new T.MeshPhongMaterial()) {
  const result=new T.Mesh(new T.BoxGeometry(),material);
  result.castShadow=true;result.receiveShadow=true;return result;
}

test('only the local body and attached accessories cast; map, remote players and effects do not',()=>{
  const scene=new T.Scene(),local=new T.Group(),remote=new T.Group(),sun=new T.DirectionalLight();
  const body=mesh(),hat=mesh(),otherBody=mesh(),brick=mesh(),shield=mesh();
  shield.castShadow=false;sun.castShadow=true;
  local.add(body,hat,shield);remote.add(otherBody);scene.add(local,remote,brick,sun);
  installCharacterShadows(scene,local);
  assert.equal(body.castShadow,true);assert.equal(hat.castShadow,true);
  assert.equal(otherBody.castShadow,false);assert.equal(brick.castShadow,false);
  assert.equal(shield.castShadow,false);assert.equal(sun.castShadow,true);
  assert.equal(brick.receiveShadow,true);
});

test('late hats, joining players, Build bricks and dropped tools obey the same rule',()=>{
  const scene=new T.Scene(),local=new T.Group();scene.add(local);
  installCharacterShadows(scene,local);
  const hat=mesh(),tool=mesh(),brick=mesh(),remote=new T.Group(),otherHat=mesh();
  local.add(hat,tool);remote.add(otherHat);scene.add(remote,brick);
  assert.equal(hat.castShadow,true);assert.equal(tool.castShadow,true);
  assert.equal(otherHat.castShadow,false);assert.equal(brick.castShadow,false);
  scene.add(tool);assert.equal(tool.castShadow,false);
  local.add(tool);assert.equal(tool.castShadow,true);
  const lateRemoteHat=mesh();remote.add(lateRemoteHat);assert.equal(lateRemoteHat.castShadow,false);
});

test('black shadows preserve texture hooks and color processing for every lit material',()=>{
  for(const [Constructor,shaderName] of [[T.MeshPhongMaterial,'phong'],[T.MeshLambertMaterial,'lambert'],[T.MeshStandardMaterial,'standard'],[T.MeshPhysicalMaterial,'physical'],[T.MeshToonMaterial,'toon']]) {
    const scene=new T.Scene(),local=new T.Group(),material=new Constructor(),ground=mesh(material);
    let called=0;material.onBeforeCompile=shader=>{called++;shader.uniforms.studs={value:2};};
    material.customProgramCacheKey=()=> 'original-studs';scene.add(local,ground);
    installCharacterShadows(scene,local);createWorldColors()(scene);
    const shader={fragmentShader:T.ShaderLib[shaderName].fragmentShader,uniforms:{}};
    material.onBeforeCompile(shader,{});
    assert.equal(called,1);assert.equal(shader.uniforms.studs.value,2);
    assert.equal((shader.fragmentShader.match(/#include <shadowmask_pars_fragment>/g)||[]).length,1);
    assert.ok(shader.fragmentShader.indexOf('shadowmask_pars_fragment')>shader.fragmentShader.indexOf('shadowmap_pars_fragment'));
    assert.ok(shader.fragmentShader.indexOf('gl_FragColor.rgb *= getShadowMask();')>shader.fragmentShader.indexOf('#include <fog_fragment>'));
    assert.match(shader.fragmentShader,/epikWorldSaturation/);
    assert.match(material.customProgramCacheKey(),/original-studs.*epik-black-character-shadow-1.*epik-world-colors-1/);
  }
});

test('replacing a Build material picks up black shadows without accumulating shader hooks',()=>{
  const scene=new T.Scene(),local=new T.Group(),brick=mesh();scene.add(local,brick);
  let renders=0;brick.onBeforeRender=()=>{renders++;};
  installCharacterShadows(scene,local);const material=new T.MeshPhongMaterial();brick.material=material;
  brick.onBeforeRender();brick.onBeforeRender();
  assert.equal(renders,2);
  const shader={fragmentShader:T.ShaderLib.phong.fragmentShader,uniforms:{}};material.onBeforeCompile(shader,{});
  assert.equal((shader.fragmentShader.match(/gl_FragColor.rgb \*= getShadowMask/g)||[]).length,1);
});

test('unlit overlays stay unchanged and multi-material receivers are supported',()=>{
  const scene=new T.Scene(),local=new T.Group(),plain=new T.MeshBasicMaterial(),a=new T.MeshPhongMaterial(),b=new T.MeshLambertMaterial();
  const original=plain.onBeforeCompile;scene.add(local,mesh(plain),mesh([a,b]));
  installCharacterShadows(scene,local);
  assert.equal(plain.onBeforeCompile,original);
  for(const material of [a,b])assert.match(material.customProgramCacheKey(),/epik-black-character-shadow-1/);
});
