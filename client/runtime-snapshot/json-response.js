// Proxies and upstream error pages may return HTML even with HTTP 200.
export async function readJSONResponse(response,label='The server'){
 if(response.headers.get('Content-Type')?.toLowerCase().includes('text/html')){
  await response.body?.cancel();
  throw new Error(label+' returned a web page instead of data (HTTP '+response.status+'). Refresh and try again.');
 }
 try{return await response.json();}
 catch{throw new Error(label+' returned invalid data (HTTP '+response.status+'). Refresh and try again.');}
}
