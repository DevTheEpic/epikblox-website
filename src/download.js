const unavailable=()=>new Response('The Windows download is temporarily unavailable. Please try again.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
export async function handleWindowsDownload(request,env){
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  try{
    const url=new URL(request.url),origin=url.origin,release=/^\/download\/Epikblox-([a-f0-9]{64})\.exe$/.exec(url.pathname)?.[1];
    const manifestResponse=await env.ASSETS.fetch(new Request(origin+(release?'/download/releases/'+release+'/windows.json':'/download/windows.json')));
    if(!manifestResponse.ok)return unavailable();
    const manifest=await manifestResponse.json();
    if(release&&manifest.sha256!==release)return unavailable();
    if(!Number.isSafeInteger(manifest.size)||manifest.size<=0||!/^[a-f0-9]{64}$/.test(manifest.sha256)||!Array.isArray(manifest.parts)||!manifest.parts.length||manifest.parts.length>32)return unavailable();
    let offset=0;
    const parts=manifest.parts.map((part,index)=>{
      const expected='/download/releases/'+manifest.sha256+'/part-'+String(index).padStart(3,'0')+'.bin';
      if(part.path!==expected||!Number.isSafeInteger(part.size)||part.size<=0||part.size>25*1024*1024)throw Error('Invalid download manifest');
      const result={...part,start:offset,end:offset+part.size-1};offset+=part.size;return result;
    });
    if(offset!==manifest.size)return unavailable();
    const etag='"'+manifest.sha256+'"';
    const headers=new Headers({'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="Epikblox.exe"','X-Content-Type-Options':'nosniff','Accept-Ranges':'none','Cache-Control':release?'public, max-age=31536000, immutable, no-transform':'public, max-age=300, no-transform',ETag:etag});
    // Workers Static Assets does not honor Range on these chunk files.
    // HTTP permits ignoring Range and sending the complete representation with
    // 200, which makes clients restart safely instead of returning a broken 206.
    // Keep the bytes in native streams to avoid buffering the installer in JS.
    headers.set('Content-Length',String(manifest.size));
    if(request.method==='HEAD')return new Response(null,{status:200,headers});
    const selected=parts;
    async function fetchPart(part){
      const response=await env.ASSETS.fetch(new Request(origin+part.path));
      if(response.status!==200||!response.body){await response.body?.cancel();throw Error('Download asset unavailable');}
      return response;
    }
    // Validate the first asset before sending the download headers. Native
    // stream piping avoids copying the full installer through JavaScript.
    const first=await fetchPart(selected[0]);
    const stream=typeof FixedLengthStream==='function'?new FixedLengthStream(manifest.size):new TransformStream();
    (async()=>{
      for(let i=0;i<selected.length;i++){
        const response=i===0?first:await fetchPart(selected[i]);
        await response.body.pipeTo(stream.writable,{preventClose:true});
      }
      const writer=stream.writable.getWriter();await writer.close();writer.releaseLock();
    })().catch(async error=>{try{await stream.writable.abort(error);}catch{}});
    return new Response(stream.readable,{status:200,headers});
  }catch{return unavailable();}
}
