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
    const headers=new Headers({'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="Epikblox.exe"','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Cache-Control':release?'public, max-age=31536000, immutable, no-transform':'public, max-age=300, no-transform',ETag:etag});
    let start=0,end=manifest.size-1,status=200;
    const range=request.headers.get('Range'),ifRange=request.headers.get('If-Range');
    if(range&&(!ifRange||ifRange===etag)){
      const match=/^bytes=(\d*)-(\d*)$/.exec(range);
      if(match&&(match[1]||match[2])){
        if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(Number(match[2]),end);}
        else{const suffix=Number(match[2]);start=Math.max(0,manifest.size-suffix);}
      }else start=-1;
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=manifest.size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+manifest.size}});
      status=206;headers.set('Content-Range',`bytes ${start}-${end}/${manifest.size}`);
    }
    headers.set('Content-Length',String(end-start+1));
    if(request.method==='HEAD')return new Response(null,{status,headers});
    const selected=parts.filter(part=>part.end>=start&&part.start<=end);
    async function fetchPart(part){
      const from=Math.max(start,part.start)-part.start,to=Math.min(end,part.end)-part.start;
      const partial=from>0||to<part.size-1;
      const response=await env.ASSETS.fetch(new Request(origin+part.path,{headers:partial?{Range:`bytes=${from}-${to}`}:{}}));
      if(response.status!==(partial?206:200)||!response.body){await response.body?.cancel();throw Error('Download asset unavailable');}
      return response;
    }
    // Validate the first asset before sending the download headers. Native
    // stream piping avoids copying the 173 MB installer through JavaScript.
    const first=await fetchPart(selected[0]);
    const stream=typeof FixedLengthStream==='function'?new FixedLengthStream(end-start+1):new TransformStream();
    (async()=>{
      for(let i=0;i<selected.length;i++){
        const response=i===0?first:await fetchPart(selected[i]);
        await response.body.pipeTo(stream.writable,{preventClose:true});
      }
      const writer=stream.writable.getWriter();await writer.close();writer.releaseLock();
    })().catch(async error=>{try{await stream.writable.abort(error);}catch{}});
    return new Response(stream.readable,{status,headers});
  }catch{return unavailable();}
}
