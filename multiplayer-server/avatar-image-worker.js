import {parentPort,workerData} from 'node:worker_threads';
import {renderAvatarSVG} from './generated/avatar-svg.js';
import {faceImageUrl,BUILT_IN_FACES,cleanFace} from '../epikblox-blank/public/faces.js';
import {loadCppCore} from '../epikblox-blank/public/native-core.js';
const origin=workerData.origin,fetchAsset=fetch;
const controllers=new Map();
 async function generate(data,deadline,signal){
  const cppReady=loadCppCore({timeoutMs:Math.max(1,Math.min(8000,deadline-Date.now()))});
  const fetchWithin=(url)=>fetchAsset(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,Math.min(12000,deadline-Date.now())))])});
  const assets={fetch:request=>{const url=new URL(request.url);return fetchWithin(new URL(url.pathname,origin));}};
  for(let i=0;i<data.items.length;i+=4)await Promise.all(data.items.slice(i,i+4).map(async item=>{const response=await fetchWithin(`${origin}/api/catalog/creations/${item._id}/${item.kind==='accessory'?'model':'image'}`);if(!response.ok)throw Error('Accessory unavailable');item.type=response.headers.get('Content-Type');item.data=Buffer.from(await response.arrayBuffer()).toString('base64');}));
  const face=cleanFace(data.profile.face);if(!BUILT_IN_FACES.includes(face)){const response=await fetchWithin(new URL(faceImageUrl(face),origin));if(response.ok)data.items.push({kind:'face',type:response.headers.get('Content-Type'),data:Buffer.from(await response.arrayBuffer()).toString('base64')});}
  await cppReady;
  if(signal.aborted||Date.now()>=deadline)throw Error('Avatar deadline exceeded');
  return renderAvatarSVG(data.profile,data.items,{ASSETS:assets},{catalog:data.catalog});
 }

parentPort.on('message',async({id,data,deadline,cancel})=>{
 if(cancel){controllers.get(cancel)?.abort();return;}
 const controller=new AbortController();controllers.set(id,controller);
 try{parentPort.postMessage({id,svg:await generate(data,deadline,controller.signal)});}catch(error){parentPort.postMessage({id,error:'Avatar unavailable',status:error.status||503});}finally{controllers.delete(id);}
});
