import worker from './worker-client111.js';
import {search115} from './search115.js';
export {EpikApi} from './worker-client111.js';
export default {...worker,async fetch(request,env,ctx){
 const path=new URL(request.url).pathname;
 if(path==='/api/search')return search115(request,r=>worker.fetch(r,env,ctx));
 const response=await worker.fetch(request,env,ctx);
 if(request.method!=='GET'||!response.headers.get('Content-Type')?.includes('text/html'))return response;
 const headers=new Headers(response.headers);for(const name of ['Content-Length','Content-Encoding','ETag'])headers.delete(name);
 let html=await response.text();
 html=html.replace(/<div class="site-auth">[\s\S]*?<\/form><\/div><\/div>/g,'<div class="site-auth"><span data-guest><a href="/new/signup">Sign Up</a></span><div data-member hidden></div></div>');
 // Suspended accounts retain a Settings disclosure so they can safely end a session.
 if(!/^\/(?:new\/)?account(?:\/|$)/.test(path))html=html.replace(/<form\b[^>]*action="\/(?:new\/)?logout"[^>]*>[\s\S]*?<\/form>/gi,match=>'<details class="session-settings"><summary>Settings</summary>'+match+'</details>');
 html=html.replace('</head>','<link rel="stylesheet" href="/search115.css"><script type="module" src="/search115.js"></script></head>');
 return new Response(html,{status:response.status,headers});
}};
