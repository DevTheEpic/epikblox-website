const COOKIE='__Host-epikblox_session';
const MAX_BYTES=65536;
const cors={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type',
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff'
};
const reply=(value,status=200)=>Response.json(value,{status,headers:cors});

function allowed(path,method) {
  if(path==='/api/policy')return ['GET','POST'].includes(method);
  if(path==='/api/policy/reject'||path==='/api/account/discord/unlink'||path==='/api/account/discord/start')return method==='POST';
  if(path==='/api/account/discord')return method==='GET';
  if(path==='/api/catalog')return method==='GET';
  if(path==='/api/catalog/buy')return method==='POST';
  if(path==='/api/game-screen93')return method==='POST';
  if(path==='/api/player-reports')return method==='POST';
  if(path==='/api/friends')return ['GET','POST'].includes(method);
  if(path==='/api/social'||path==='/api/chat')return method==='GET';
  if(['/api/chat/send','/api/chat/read','/api/chat/block'].includes(path))return method==='POST';
  if(path==='/api/account/email')return method==='GET';
  if(path==='/api/account/security')return method==='GET';
  if(['/api/account/security/setup','/api/account/security/enable','/api/account/security/disable','/api/password-reset/request','/api/password-reset/complete'].includes(path))return method==='POST';
  if(path==='/api/password-reset/discord/status')return method==='GET';
  if(['/api/password-reset/discord/lookup','/api/password-reset/discord/request'].includes(path))return method==='POST';
  if(['/api/account/email/send','/api/account/email/verify'].includes(path))return method==='POST';
  if(path==='/api/appeals')return ['GET','POST'].includes(method);
  if(['/login','/signup','/logout','/api/avatar','/api/multiplayer-ticket'].includes(path))return method==='POST';
  if(['/api/me','/api/members','/api/db-status'].includes(path))return method==='GET';
  return /^\/api\/forums(?:\/[A-Za-z0-9_-]+){0,3}$/.test(path)&&['GET','POST'].includes(method);
}

async function readBody(request) {
  const reader=request.body?.getReader();
  if(!reader)throw new Error('Missing request.');
  const decoder=new TextDecoder();let bytes=0,text='';
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;
    if(bytes>MAX_BYTES){await reader.cancel();throw new Error('Request is too large.');}
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}

export async function handlePortableRequest(request,dispatch) {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(request.method==='GET')return reply({ok:true,version:1,authentication:'bearer'});
  if(request.method!=='POST')return reply({error:'Use POST.'},405);
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);

  let input;
  try{input=await readBody(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  if(!input||typeof input.path!=='string'||input.path.length>2048||!input.path.startsWith('/')||input.path.startsWith('//'))return reply({error:'Invalid path.'},400);
  const origin=new URL(request.url).origin,url=new URL(input.path,origin);
  const method=String(input.method||'GET').toUpperCase();
  if(url.origin!==origin||url.hash||!allowed(url.pathname,method))return reply({error:'Unsupported operation.'},400);
  if(input.body!==undefined&&typeof input.body!=='string')return reply({error:'Invalid body.'},400);
  const contentType=String(input.contentType||'application/json').split(';')[0].trim();
  if(!['application/json','application/x-www-form-urlencoded'].includes(contentType))return reply({error:'Unsupported content type.'},415);

  const authorization=request.headers.get('Authorization');
  const token=authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(authorization&&!token)return reply({error:'Invalid authorization.'},401);
  const headers=new Headers({'Origin':origin,'Content-Type':contentType});
  // Ambient browser cookies are never forwarded. Only an explicit bearer session is used.
  if(token)headers.set('Cookie',COOKIE+'='+token);
  const internal=new Request(url,{method,headers,...(method==='GET'?{}:{body:input.body||''})});
  try {
    const response=await dispatch(internal);
    const cookie=response.headers.get('Set-Cookie');
    const issued=cookie?.match(/(?:^|,\s*)__Host-epikblox_session=([A-Za-z0-9_-]*)/);
    const responseHeaders={};
    for(const name of ['Content-Type','Location','Allow','Retry-After']){
      const value=response.headers.get(name);if(value)responseHeaders[name]=value;
    }
    return reply({status:response.status,headers:responseHeaders,body:await response.text(),
      ...(issued?{session:issued[1]||null}:{})});
  }catch{return reply({error:'The account service is unavailable. Please try again.'},503);}
}
