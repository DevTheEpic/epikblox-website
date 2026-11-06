// The page checks the server-directory response before exposing room controls.
import {removeSignupAlphaKey} from './signup-presentation.js';
import {replaceBrickNews} from './brick-news.js';
import {normalizeBuiltinOwnerHTML} from './game-owner76.js';
import {recentHomeHTML} from './recent-games78.js';
import {addDiscordRecovery109} from './discord-recovery-presentation109.js';
export async function socialPresentation(request,response,{multiplayerReady=true}={}){
 const path=new URL(request.url).pathname;
 if(request.method!=='GET'||!response.ok||!response.headers.get('Content-Type')?.includes('text/html'))return response;
 const html=addDiscordRecovery109(recentHomeHTML(normalizeBuiltinOwnerHTML(removeSignupAlphaKey(replaceBrickNews(await response.text(),path),path),path),path),path);
 const headers=new Headers(response.headers);
 for(const name of ['Content-Length','Content-Encoding','ETag','Last-Modified'])headers.delete(name);
 headers.set('Cache-Control','private, no-store');
 if(/^\/(?:new\/)?forgot(?:\/|\/index\.html)?$/.test(path))headers.set('Referrer-Policy','no-referrer');
 if(!html.includes('</head>')||html.includes('data-epik-social-assets'))return new Response(html,{status:response.status,statusText:response.statusText,headers});
const assets=/^\/(?:new\/)?play(?:\/|$)/.test(path)?'<link data-epik-social-assets rel="stylesheet" href="/game-loading-2017.css?v=76"><script type="module" src="/game-loading-2017.js?v=76"></script>':'<link data-epik-social-assets rel="stylesheet" href="/social.css?v=77"><script type="module" src="/social.js?v=61"></script><script type="module" src="/image-recovery.js?v=61"></script><link rel="stylesheet" href="/community-ui.css?v=62"><script type="module" src="/community-ui.js?v=62"></script>';
 const gameAssets=multiplayerReady&&/^\/(?:new\/)?games\/[^/]+/.test(path)?'<link rel="stylesheet" href="/game-page-2017.css?v=65"><script type="module" src="/game-page-2017.js?v=76"></script>':'';
 const avatarAssets=/^\/(?:new\/)?characters?(?:\/|$)/.test(path)?'<link rel="stylesheet" href="/avatar-mode75.css?v=93">':'';
 const gameUI=/^\/(?:new\/)?(?:play|build)(?:\/|$)/.test(path)?'<link rel="stylesheet" href="/game-ui-2017.css?v=86"><script type="module" src="/game-ui-2017.js?v=93"></script>':'';
 const recent=html.includes('id="recent-games78"')?'<link rel="stylesheet" href="/recent-games78.css?v=78"><script type="module" src="/recent-games78.js?v=78"></script>':'';
 return new Response(html.replace('</head>',assets+gameAssets+avatarAssets+gameUI+recent+'</head>'),{status:response.status,statusText:response.statusText,headers});
}
