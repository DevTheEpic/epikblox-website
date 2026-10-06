import {parentPort,workerData} from 'node:worker_threads';
import {renderAvatarSVG} from './generated/avatar-svg.js';
import {faceImageUrl,BUILT_IN_FACES,cleanFace} from '../epikblox-blank/public/faces.js';
const origin=workerData.origin,fetchAsset=fetch;
 const assets={fetch:request=>{const url=new URL(request.url);return fetchAsset(new URL(url.pathname,origin),{redirect:'error',signal:AbortSignal.timeout(12000)});}};
 async function generate(query){
  const profileResponse=await fetchAsset(origin+'/api/avatar-profile?'+query,{redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!profileResponse.ok)throw Object.assign(Error('Avatar unavailable'),{status:profileResponse.status===404?404:503});
  const data=await profileResponse.json();
  for(let i=0;i<data.items.length;i+=4)await Promise.all(data.items.slice(i,i+4).map(async item=>{const response=await fetchAsset(`${origin}/api/catalog/creations/${item._id}/${item.kind==='accessory'?'model':'image'}`,{redirect:'error',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Accessory unavailable');item.type=response.headers.get('Content-Type');item.data=Buffer.from(await response.arrayBuffer()).toString('base64');}));
  const face=cleanFace(data.profile.face);if(!BUILT_IN_FACES.includes(face)){const response=await fetchAsset(new URL(faceImageUrl(face),origin),{redirect:'error',signal:AbortSignal.timeout(12000)});if(response.ok)data.items.push({kind:'face',type:response.headers.get('Content-Type'),data:Buffer.from(await response.arrayBuffer()).toString('base64')});}
  return renderAvatarSVG(data.profile,data.items,{ASSETS:assets},{catalog:data.catalog});
 }

parentPort.on('message',async({id,query})=>{try{parentPort.postMessage({id,svg:await generate(query)});}catch(error){parentPort.postMessage({id,error:'Avatar unavailable',status:error.status||503});}});
