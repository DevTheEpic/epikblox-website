import {readJSONResponse} from './json-response.js';

// Only retry reads. A timed-out write may already have committed on the server.
export async function reliableJSON(url,options={}, {fetcher=fetch,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),attempts=3}={}) {
  const method=(options.method||'GET').toUpperCase(),limit=method==='GET'?attempts:1;
  for(let attempt=0;attempt<limit;attempt++) {
    try {
      const response=await fetcher(url,{cache:'no-store',credentials:'same-origin',...options,signal:options.signal||AbortSignal.timeout(15000)});
      let data;
      try{data=await readJSONResponse(response);}catch(error){error.status=response.status;throw error;}
      if(!response.ok){const error=Error(data.error||'Could not load your game.');error.status=response.status;error.code=data.code;throw error;}
      return data;
    }catch(error){
      const retryable=!error.status||error.status===200||error.status===408||error.status===429||error.status>=500;
      if(!retryable||attempt+1>=limit||options.signal?.aborted)throw error;
      await wait(500*2**attempt);
    }
  }
}
