import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {replaceMovement} from './modern-r6-movement.mjs';
const root=new URL('../',import.meta.url),original=await fs.readFile(new URL('reference/animations67/Avatar-before.glb',root));
const expected='1c66f652b7c3bbf10201dbb9b68d092b5699023dd5c5af83250a448dccf12ef7';
if(createHash('sha256').update(original).digest('hex')!==expected)throw Error('Avatar baseline changed');
const {bytes,replaced}=replaceMovement(original);
for(const location of ['dist/src/Avatar-2008.glb','src/Avatar-2008.glb']){
 const file=new URL(location,root);await fs.mkdir(new URL('.',file),{recursive:true});await fs.writeFile(file,bytes);
}
console.log(JSON.stringify({replaced,gait:'R6 run',preserved:['Sit','ToolHold','ToolSlash','ToolLunge','rig','geometry','textures','equipment transitions'],bytes:bytes.length}));
