import {cp,rm} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const output=new URL('dist/',root);
await rm(output,{recursive:true,force:true});
await cp(new URL('epikblox-blank/public/',root),output,{recursive:true});
console.log('Built EpikBlox website assets.');
