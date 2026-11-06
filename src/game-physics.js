const IMPORT='import {configurePhysicsWorld as __epikPhysics71,advanceProjectile as __epikProjectile71,alignProjectile as __epikRocket71} from "/physics-quality.js?v=71";\n';

// Change only the known constructor and projectile integration statements;
// preserve every other byte of the newer deployed game build.
export function patchGamePhysics(source){
 if(source.startsWith(IMPORT))return {source,patched:true};
 const world=/this\.world\.timestep=([\w$]+),this\.controller=this\.world\.createCharacterController\(/g;
 if([...source.matchAll(world)].length!==1)throw Error('Physics world signature mismatch');
 const movement=/([\w$]+)\.kind!=="rocket"&&\(\1\.v\.y-=\(\1\.kind==="paintball"\?106\.2:196\.2\)\*([\w$]+)\),\1\.p\.addScaledVector\(\1\.v,\2\),\1\.mesh\.position\.copy\(\1\.p\),\1\.audio&&\1\.audio\.position\.copy\(\1\.p\),\1\.v\.lengthSq\(\)>\.001&&\1\.mesh\.quaternion\.setFromUnitVectors\([\w$]+,\1\.v\.clone\(\)\.normalize\(\)\)/g;
 const matches=[...source.matchAll(movement)];if(matches.length!==1)throw Error('Projectile integration signature mismatch');
 const before=source.slice(0,matches[0].index),head=[...before.matchAll(/async function [\w$]+\(\{scene:([\w$]+),physics:([\w$]+),listener:/g)].at(-1);
 if(!head||matches[0].index-head.index>16000)throw Error('Combat view boundary mismatch');
 const physics=head[2];
 source=source.replace(world,(_,step)=>`this.world.timestep=${step},__epikPhysics71(this.world),this.controller=this.world.createCharacterController(`);
 source=source.replace(movement,(_,item,dt)=>`__epikProjectile71(${item},${dt},${physics})`);
 return {source:IMPORT+source,patched:true};
}
