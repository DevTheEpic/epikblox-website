import test from 'node:test';import assert from 'node:assert/strict';import fs from'node:fs/promises';
import {patchClient112,patchBuild112}from'../../client/patch-client112.mjs';import {patchGameTerrain119,patchBuildTerrain119}from'../../client/patch-terrain119.mjs';
test('all map profiles in the Play bundle enter the shared terrain renderer',async()=>{
 const source=patchGameTerrain119(patchClient112(await fs.readFile('client/runtime-snapshot/game.js','utf8')));
 assert.ok(source.includes('async function Uf(s,e,t={}){if(!e)return null;return __terrain105(s,e,t);'));assert.ok(source.includes('addEpikTerrain119 as __terrain105'));assert.ok(!source.includes('if(e.renderProfile==="revival2016")return __terrain105'));
});
test('Build terrain enters the same renderer; drifted patch boundaries fail closed',async()=>{
 const raw=patchBuild112(await fs.readFile('client/runtime-snapshot/build/client.js','utf8')),source=patchBuildTerrain119(raw);
 assert.ok(source.includes('async function fp(s,e,t={}){if(!e)return null;return __terrain119(s,e,t);'));assert.throws(()=>patchBuildTerrain119(source));
 assert.throws(()=>patchGameTerrain119('incompatible upstream bundle'));
});
