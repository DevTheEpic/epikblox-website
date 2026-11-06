import {handleGameLighting} from './game-lighting.js';
import {patchGameplayLab97} from './game-feel97.js';
import {bodyTypeFor} from './avatar-rig.js';
import {gameplayLabMap97} from '../epikblox-blank/public/gameplay-lab97-map.js';
import {terrainMap106,terrainLabHTML106} from './terrain-lab106.js';

const base='/api/gameplay-lab97';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'};
export const gameplayLabHTML97=`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Private control lab · EpikBlox</title>
<link rel="stylesheet" href="/gameplay-lab97.css?v=97">
<script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/addons/"}}</script>
</head><body><aside id="lab97" aria-label="Private gameplay test">
<details open><summary>EpikBlox · private control lab <span id="mode97"></span></summary>
<div class="lab-body"><p>Local movement test. Existing games and saved maps are separate. Multiplayer and tools are not being tested here.</p>
<nav aria-label="Compare controls"><a href="?mode=baseline">Baseline</a><a href="?mode=checkpoint">Checkpoint 2</a><a href="/games">Leave</a></nav>
<label>Test station <select id="station97" disabled></select></label>
<button id="reset97" disabled>Reset this station</button>
<details><summary>Controls and known issues</summary><p>WASD to move, Space to jump, right-drag to turn, wheel to zoom. Touch uses the existing joystick, jump button, and view gestures.</p><p>Compare the first step, stopping, repeated jumps, stairs, and leaving a wall with the camera. Checkpoint 2 adds capsule-swept moving-platform carry. Baseline keeps the current production platform behavior.</p><p>Checkpoint 2 keeps speed and jump timing. It removes the avatar's extra simulation-tick delay, clears queued jumps on focus changes, limits camera recovery after walls, and tries a 1.05-stud step limit.</p></details>
<label>Focus test · local notes <input id="notes97" type="text" autocomplete="off" placeholder="Typing here should stop movement"></label>
<output id="status97" role="status">Loading your account and the test map…</output>
<output id="metrics97" aria-label="Live movement measurements"></output>
</div></details></aside><script type="module" src="/gameplay-lab97.js?v=104"></script></body></html>`;

export async function handleGameplayLab97(request,env,getUser,{getBundle=handleGameLighting}={}){
 const url=new URL(request.url);
 if(url.pathname!==base&&!url.pathname.startsWith(base+'/'))return null;
 if(request.method!=='GET')return new Response('Method not allowed',{status:405,headers:{...headers,Allow:'GET'}});
 const user=await getUser(request,env);
 if(!user)return new Response('Sign in to EpikBlox as Bustus, then reopen this private lab.',{status:401,headers});
 if(user.playerId!==4||user.username?.toLowerCase()!=='bustus'||user.networkBan||user.moderation?.ban&&(!user.moderation.ban.expiresAt||new Date(user.moderation.ban.expiresAt)>new Date()))return new Response('This development lab is private.',{status:403,headers});
 if(url.pathname===base+'/terrain106')return new Response(terrainLabHTML106,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
 if(url.pathname===base+'/terrain106/session')return Response.json({user:{loggedIn:true,username:user.username,playerId:user.playerId,data:{...user.data,bodyType:bodyTypeFor(user)}},map:terrainMap106},{headers});
 if(url.pathname===base)return new Response(gameplayLabHTML97,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
 if(url.pathname===base+'/session')return Response.json({user:{loggedIn:true,username:user.username,playerId:user.playerId,data:{...user.data,bodyType:bodyTypeFor(user)}},map:gameplayLabMap97()},{headers});
 if(url.pathname===base+'/client.js'){
  const mode=url.searchParams.get('mode')||'baseline';
  if(!['baseline','checkpoint'].includes(mode))return new Response('Unknown checkpoint',{status:400,headers});
  try{
   const response=await getBundle(new Request(new URL('/game.js',url)),env);
   if(!response?.ok)throw Error('Game unavailable');
   return new Response(patchGameplayLab97(await response.text(),{mode}),{headers:{...headers,'Content-Type':'application/javascript; charset=utf-8'}});
  }catch(error){console.error('Private gameplay lab:',error.message);return new Response('The lab needs to be updated for this game version.',{status:503,headers});}
 }
 return new Response('Not found',{status:404,headers});
}
