import test from 'node:test';import assert from 'node:assert/strict';import * as T from 'three';
import {terrainMaterial105} from '../epikblox-blank/public/terrain105.js';
import {simplifyMaterials106} from '../epikblox-blank/public/terrain106.js';
test('matte finish changes only specular light, preserving original diffuse and normal texture shaders',()=>{
 const make=()=>({uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader}),material=terrainMaterial105({});
 const original=make();material.onBeforeCompile(original);simplifyMaterials106(material);const matte=make();material.onBeforeCompile(matte);
 assert.equal(matte.vertexShader,original.vertexShader);
 const restored=matte.fragmentShader.replace('float terrainSpecular107(vec4 uv){return uv.w<.3?0.0:uv.z>.6?.1:.04;}\n','').replace('float specularStrength=terrainParams105.r*dot(vec3(terrainSpecular107(vTerrainUv0),terrainSpecular107(vTerrainUv1),terrainSpecular107(vTerrainUv2)),vTerrainWeights);','float specularStrength=terrainParams105.r;');assert.equal(restored,original.fragmentShader);
 assert.deepEqual(material.userData.style106,{grassTexture:1,rockTexture:1,sandTexture:1,normalDetail:1,grassSpecular:0,rockSpecular:.1,sandSpecular:.04});material.dispose();
});
