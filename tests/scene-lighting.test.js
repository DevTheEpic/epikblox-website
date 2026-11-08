import assert from 'node:assert/strict';
import test from 'node:test';
import {newBuildWorld,cleanBuildWorld,publicBuildWorld,buildWorldToMap} from '../src/build-model.js';
import {applyBuildChanges,buildChanges,reverseBuildChanges} from '../src/build-operations.js';
import {minimumStudioFormat} from '../src/studio-world.js';
test('old places remain writable and baseplate deletion can be reversed',()=>{
  const world=newBuildWorld();world.parts[0].locked=true;
  const before=cleanBuildWorld(world),after={...before,parts:before.parts.slice(1)};
  const edits=buildChanges(before,after);
  assert.deepEqual(applyBuildChanges(before,edits),after);
  assert(applyBuildChanges(after,reverseBuildChanges(edits)).parts.some(p=>p.id==='baseplate'));
  assert.equal(minimumStudioFormat(before),2);
});
test('lit objects, materials, folder hierarchy and empty tool inventory survive publication',()=>{
  const world=newBuildWorld();const base=cleanBuildWorld(world);
  for(const kind of ['Point','Spot','Surface']){
    const model={id:'lights',name:'Lamps',kind:'Folder'};
    const lamp={...world.parts[0],id:'lamp',parent:'lights',roughness:0.2,metalness:0.75,castShadow:false,
      light:{kind,color:'#ffccaa',range:48,brightness:5,angle:80,face:'Bottom',shadows:true}};
    const lit=cleanBuildWorld({...world,models:[model],parts:[...world.parts,lamp],starterTools:[]});
    assert.equal(minimumStudioFormat(lit),4);
    assert.deepEqual(lit,cleanBuildWorld(publicBuildWorld(lit)));
    const map=buildWorldToMap(lit);
    assert.deepEqual(map.tools,[]);assert.deepEqual(map.models,[model]);assert.deepEqual(map.parts.at(-1).light,lamp.light);
    const changes=buildChanges(base,lit);assert.deepEqual(applyBuildChanges(base,changes),lit);
    assert.deepEqual(applyBuildChanges(lit,reverseBuildChanges(changes)),base);
    assert.throws(()=>cleanBuildWorld({...world,parts:[{...lamp,light:{...lamp.light,range:Infinity}}]}));
    assert.throws(()=>cleanBuildWorld({...world,starterTools:[11]})); // owner-only radio is never place-granted
  }
});
