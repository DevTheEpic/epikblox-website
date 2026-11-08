// Known public regression inputs. This module accepts appearances only, never account records.
// Pin the manifest itself before using its four byte counts, filenames and SHA-256 values.
import {createHash} from 'node:crypto';
import {lstat,open} from 'node:fs/promises';
import {dirname,join} from 'node:path';

const expectedManifest=[716,'d4d361b1a252e497a0a1c2eb5eae4127db2bb36cd21d8d653f47703399f492e1'];
const expectedProfile=[1148,'f768f5ce7170565259dda89db81bb7f68eb66330bfa3c3131ff534cf762f5dc0'];
const creator='StudioCreator', visor='2026-epikblox-visor';
const limit=512*1024; // Largest original is a 326,097 byte PNG.

async function pinned(path,size,digest){
  const error=()=>Error('Offline avatar file is missing or has changed: '+path.split(/[\\/]/).pop()+'. Extract the supplied test inputs and use the matching diagnostic app.');
  if(!Number.isSafeInteger(size)||size<1||size>limit || !/^[a-f0-9]{64}$/.test(digest))throw error();
  const meta=await lstat(path).catch(()=>null);
  if(!meta?.isFile()||meta.size!==size)throw error();
  const handle=await open(path,'r');
  try{
    if(!(await handle.stat()).isFile())throw error();
    const bytes=Buffer.alloc(size+1);
    let length=0;
    while(length<bytes.length){
      const {bytesRead}=await handle.read(bytes,length,bytes.length-length,length);
      if(!bytesRead)break;
      length+=bytesRead;
    }
    const result=bytes.subarray(0,size);
    if(length!==size||createHash('sha256').update(result).digest('hex')!==digest)throw error();
    return result;
  }finally{await handle.close();}
}

export async function loadAvatarReplay(folder,runtime,outfit='full'){
  const options={full:null,body:'none',shirt:'shirt',pants:'pants',visor:'builtin',plush:'accessory'};
  if(!Object.hasOwn(options,outfit))throw Error('Choose --outfit=full, body, shirt, pants, visor, or plush.');
  const selectedKind=options[outfit];
  const files=JSON.parse(await pinned(join(folder,'manifest.json'),...expectedManifest));
  const saved=JSON.parse(await pinned(join(folder,'profile.json'),...expectedProfile));
  const assets=new Map(),selected=new Set();
  for(const {id,kind,bytes,sha256} of files){
    const builtin=kind==='builtin',mesh=builtin||kind==='accessory';
    const filename=id+(mesh?'.glb':'.png');
    const route=builtin?'/assets/accessories/'+filename:'/api/catalog/creations/'+id+(mesh?'/model':'/image');
    const contents=await pinned(join(folder,filename),bytes,sha256);
    if(builtin && runtime){
      // The shipped native renderer reads this exact visor from its bundle.
      await pinned(join(dirname(runtime),'assets','accessories',visor+'.glb'),bytes,sha256);
    }
    if(!selectedKind||selectedKind===kind)selected.add(id);
    assets.set(route,{contents,mime:mesh?'model/gltf-binary':'image/png'});
  }
  const {face,bodyColors}=saved.profile;
  const equippedItems=saved.profile.equippedItems.filter(id=>selected.has(id));
  const appearance={face,bodyColors,equippedItems};
  return {
    isAsset:req=>req.method==='GET'&&assets.has(new URL(req.url).pathname)&&!new URL(req.url).search,
    asset(req){
      const file=assets.get(new URL(req.url).pathname);
      return new Response(file.contents,{headers:{'Content-Type':file.mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    },
    async profile(response){
      if(!response.ok)return response;
      const data=await response.json();
      if(data.profile?.username===creator){
        data.profile={...data.profile,...appearance};
        data.items=saved.items.filter(item=>selected.has(item._id));
      }
      return Response.json(data,{headers:response.headers,status:response.status});
    },
    ticketUser(user){
      if(user?.username!==creator)return user;
      // Only this transient object is passed to the existing HMAC ticket signer.
      return {...user,data:{...user.data,...appearance,ownedItems:[...(user.data?.ownedItems||[]),...equippedItems]}};
    }
  };
}
