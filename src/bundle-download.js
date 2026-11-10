// A single ZIP download, streamed from immutable static chunks.
const unavailable=()=>new Response('The EpikBlox ZIP is temporarily unavailable. Please try again.',{status:503,headers:{'Cache-Control':'no-store'}});
export async function handleInstallerDownload(request,env){
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 const failed=()=>new Response('The Windows installer is temporarily unavailable. Please try again.',{status:503,headers:{'Cache-Control':'no-store'}});
 try{
  const load=path=>env.ASSETS.fetch(new Request(new URL(path,request.url)));
  const feed=await load('/download/bundle.json');
  if(!feed.ok)return failed();
  const installer=(await feed.json()).windowsInstaller;
  if(installer?.filename!=='einstall.exe'||!Number.isSafeInteger(installer.size)||installer.size<=0||installer.size>25*1024*1024||
      !/^[a-f0-9]{64}$/.test(installer.sha256)||installer.path!=='/download/installers/'+installer.sha256+'/einstall.exe')return failed();
  const headers={'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="einstall.exe"',
   'Content-Length':String(installer.size),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','ETag':'"'+installer.sha256+'"'};
  if(request.method==='HEAD')return new Response(null,{headers});
  const asset=await load(installer.path);
  if(!asset.ok)return failed();
  const bytes=await asset.arrayBuffer();
  if(bytes.byteLength!==installer.size)return failed();
  const sum=await crypto.subtle.digest('SHA-256',bytes);
  const hex=Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('');
  return hex===installer.sha256?new Response(bytes,{headers}):failed();
 }catch{return failed();}
}
export async function handleBundleDownload(request,env){
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 try{
  const origin=new URL(request.url).origin,response=await env.ASSETS.fetch(new Request(origin+'/download/bundle.json'));
  if(!response.ok)return unavailable();const m=await response.json();
  if(!['Epikblox64.zip','Epikblox.zip'].includes(m.filename)||!/^[a-f0-9]{64}$/.test(m.sha256)||!Number.isSafeInteger(m.size)||m.size<1||!Array.isArray(m.parts)||!m.parts.length||m.parts.length>32)return unavailable();
  let size=0;for(let i=0;i<m.parts.length;i++){const p=m.parts[i];if(p.path!==`/download/bundles/${m.sha256}/part-${String(i).padStart(3,'0')}.bin`||!Number.isSafeInteger(p.size)||p.size<1||p.size>25*1024*1024)throw Error('Invalid ZIP chunk');size+=p.size;}if(size!==m.size)return unavailable();
  const filename=m.filename==='Epikblox64.zip'?'Epikblox64.zip':new URL(request.url).pathname==='/download/Epikblox%20Windows.zip'?'Epikblox Windows.zip':'Epikblox.zip';
  const headers={'Content-Type':'application/zip','Content-Disposition':`attachment; filename="${filename}"`,'Content-Length':String(size),'Cache-Control':'no-store, no-transform','X-Content-Type-Options':'nosniff',ETag:'"'+m.sha256+'"'};
  if(request.method==='HEAD')return new Response(null,{headers});
  const part=async p=>{const r=await env.ASSETS.fetch(new Request(origin+p.path));if(r.status!==200||!r.body){await r.body?.cancel();throw Error('ZIP chunk unavailable');}return r;};
  const first=await part(m.parts[0]),stream=typeof FixedLengthStream==='function'?new FixedLengthStream(size):new TransformStream();
  (async()=>{for(let i=0;i<m.parts.length;i++)await(i===0?first:await part(m.parts[i])).body.pipeTo(stream.writable,{preventClose:true});const w=stream.writable.getWriter();await w.close();w.releaseLock();})().catch(async e=>{try{await stream.writable.abort(e);}catch{}});
  return new Response(stream.readable,{headers});
 }catch{return unavailable();}
}
