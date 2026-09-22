import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function installRadioAssets(output){
  const url='https://incompetech.com/music/royalty-free/mp3-royaltyfree/Cipher2.mp3';
  let data;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(45000)});
      if(!response.ok)throw new Error('Cipher download failed: '+response.status);
      data=Buffer.from(await response.arrayBuffer());
      if(createHash('sha256').update(data).digest('hex')!=='d3d0614535a61d748e2fd8d5117fc4d781022a7624794802a2462d8af3fdd522')throw new Error('Cipher download did not match the verified recording.');
      break;
    }catch(error){if(attempt===2)throw error;}
  }
  const destination=join(output,'assets','boombox');
  await mkdir(destination,{recursive:true});
  await writeFile(join(destination,'cipher.mp3'),data);
}
