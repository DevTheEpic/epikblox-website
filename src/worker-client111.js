// App-only gameplay release. Account, moderation and game server APIs remain live.
import compiledCore from '../epikblox-blank/public/native/epik-core.wasm';
import {configureCppCore} from '../epikblox-blank/public/native-core.js';
import webpDecoder from '@jsquash/webp/codec/dec/webp_dec.wasm';
import {configureAvatarWebP} from './avatar-pixels.js';
import {handleAvatarView75} from './avatar-view75.js';
import {socialPresentation} from './social-presentation.js';
import {clientOnly111} from './client-only111.js';
import {communityAppClient,communityAppRequired} from './community-access.js';
import worker from './worker.js';
configureCppCore(compiledCore);configureAvatarWebP(webpDecoder);
export {EpikApi} from './worker.js';
export default {...worker,async fetch(request,env,ctx){
 const blocked=clientOnly111(request);if(blocked)return blocked;
 const path=new URL(request.url).pathname;
 if(path==='/api/multiplayer-ticket'&&!communityAppClient(request,env))return communityAppRequired();
 const response=await handleAvatarView75(request,env)||await socialPresentation(request,await worker.fetch(request,env,ctx));
 if(request.method!=='GET'||!response.ok||!response.headers.get('Content-Type')?.includes('text/html'))return response;
 const headers=new Headers(response.headers);for(const name of ['Content-Length','Content-Encoding','ETag'])headers.delete(name);
 let html=await response.text();
 if(/^\/(?:new\/)?games(?:\/|$)/.test(path))html=html.replaceAll('Launches in your browser.','Opens in EpikBlox Client.').replaceAll('Web browser','EpikBlox Client').replaceAll('Download the app','Play');
 if(/^\/(?:new\/)?download(?:\/|$)/.test(path))html=html.replace(/<a class="download-button" href="\/download\/Epikblox\.apk"[^>]*>[\s\S]*?<\/a>/,'<button class="download-button" disabled aria-label="Android client update unavailable">Unavailable</button>').replace('Android 9 or newer · Online app','Android gameplay client update pending. Use Windows to play.');
 return new Response(html.replace('</head>','<script type="module" src="/app-launch111.js"></script></head>'),{status:response.status,headers});
}};
