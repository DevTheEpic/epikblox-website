function bridgeClient(api) {
  let connected=false;
  addEventListener('message',event=>{
    if(connected||event.source!==parent||parent===self||event.data?.type!=='epik-account-connect-v2'||!event.ports[0])return;
    connected=true;
    const port=event.ports[0],active=new Map();
    port.onmessage=async({data})=>{
      if(data?.type==='cancel'){active.get(data.id)?.abort();return;}
      if(data?.type!=='request'||!Number.isSafeInteger(data.id)||active.has(data.id)||active.size>=12)return;
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
      active.set(data.id,controller);
      try {
        if(!data.input||JSON.stringify(data.input).length>65536)throw new Error('Invalid account request.');
        if(data.token&&!/^[A-Za-z0-9_-]{43}$/.test(data.token))throw new Error('Invalid account session.');
        const response=await fetch(api,{method:'POST',credentials:'omit',cache:'no-store',
          headers:{'Content-Type':'application/json',...(data.token?{Authorization:'Bearer '+data.token}:{})},
          body:JSON.stringify(data.input),signal:controller.signal});
        let result;try{result=await response.json();}catch{throw new Error('Account server returned HTTP '+response.status+'.');}
        port.postMessage({id:data.id,status:response.status,result});
      }catch(error){port.postMessage({id:data.id,error:error.name==='AbortError'?'The account server took too long to respond.':error.message});}
      finally{clearTimeout(timer);active.delete(data.id);}
    };
    port.start();port.postMessage({type:'ready',version:2});
  });
}

export function handlePortableBridge(request) {
  if(request.method!=='GET')return new Response('Method not allowed',{status:405,headers:{Allow:'GET'}});
  const origin=new URL(request.url).origin,nonce=crypto.randomUUID().replaceAll('-','');
  const source='('+bridgeClient.toString()+')('+JSON.stringify(origin+'/api/portable')+');';
  return new Response('<!doctype html><html><head><meta charset="utf-8"><title>EpikBlox account connection</title></head><body><script nonce="'+nonce+'">'+source+'</script></body></html>',{
    headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src "+origin+"; base-uri 'none'; form-action 'none'"}
  });
}
