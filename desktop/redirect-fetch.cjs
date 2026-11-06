const {Readable,Writable}=require('node:stream');

function responseHeaders(values){
 const headers=new Headers();
 for(const [name,value] of Object.entries(values||{}))for(const item of Array.isArray(value)?value:[value])if(typeof item==='string')headers.append(name,item);
 return headers;
}
// Electron 44 net.fetch({redirect:'manual'}) rejects every redirect instead of
// returning its 3xx response. Relay it through ClientRequest so Chromium can
// navigate normally, including canonical community URLs and login redirects.
function createRedirectFetch(ses,request){
 return (input,options={})=>new Promise((resolve,reject)=>{
  const req=new Request(input,options);
  if(req.signal.aborted){reject(req.signal.reason);return;}
  const origin=req.headers.get('Origin')||undefined;
  const client=request({session:ses,url:req.url,method:req.method,origin,credentials:options.credentials||'include',redirect:'manual',bypassCustomProtocolHandlers:true,cache:req.cache,referrerPolicy:req.referrerPolicy});
  const abort=()=>{reject(req.signal.reason||new DOMException('Request cancelled','AbortError'));client.abort();};
  const cleanup=()=>req.signal.removeEventListener('abort',abort);
  req.signal.addEventListener('abort',abort,{once:true});
  client.once('close',cleanup);
  client.on('error',error=>{cleanup();reject(error);});
  client.on('redirect',(status,_method,url,values)=>{
   const headers=responseHeaders(values);headers.set('Location',url);
   resolve(new Response(null,{status,headers}));cleanup();client.abort();
  });
  client.on('response',incoming=>{
   try{
    const headers=responseHeaders(incoming.headers);
    // ClientRequest delivers decoded bytes; do not advertise compressed length
    // or encoding when the protocol handler streams those bytes to Chromium.
    if(headers.has('Content-Encoding')){headers.delete('Content-Encoding');headers.delete('Content-Length');}
    const noBody=req.method==='HEAD'||[204,205,304].includes(incoming.statusCode);
    resolve(new Response(noBody?null:Readable.toWeb(incoming),{status:incoming.statusCode,statusText:incoming.statusMessage,headers}));
   }catch(error){cleanup();reject(error);client.abort();}
  });
  try{
   for(const [key,value] of req.headers)client.setHeader(key,value);
   if(req.body)req.body.pipeTo(Writable.toWeb(client)).catch(error=>{cleanup();reject(error);client.abort();});
   else client.end();
  }catch(error){cleanup();reject(error);client.abort();}
 });
}
module.exports={createRedirectFetch};
