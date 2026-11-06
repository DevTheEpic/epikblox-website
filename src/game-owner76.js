import {gameById} from '../epikblox-blank/public/game-definitions.js';
import {FALLBACK_GAME_OWNER,FALLBACK_GAME_OWNER_ID} from '../epikblox-blank/public/game-owner76.js';
import {gameOwners} from './game-owners75.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function normalizeBuiltinOwnerHTML(html,path){
 const match=/^\/(?:new\/)?games\/([a-z0-9-]+)(?:\/|$)/.exec(path);
 if(!match||!gameById(match[1]))return html;
 const prefix=path.startsWith('/new/')?'/new':'';
 return html.replace(/(<dt\b[^>]*>\s*Author\s*<\/dt>\s*)<dd\b[^>]*>[\s\S]*?<\/dd>/i,`$1<dd><a href="${prefix}/users/${FALLBACK_GAME_OWNER_ID}">${FALLBACK_GAME_OWNER}</a></dd>`);
}
export async function handleGameOwner(request,env,useDatabase){
 if(!['GET','HEAD'].includes(request.method))return reply({error:'Use GET.'},405);
 const key=new URL(request.url).searchParams.get('game')||'';
 const community=/^community-([1-9][0-9]{0,14})$/.exec(key);
 if(!community&&!gameById(key))return reply({error:'Game not found.'},404);
 return useDatabase(env,async db=>{
  const game=community?await db.collection('publishedGames').findOne({placeId:Number(community[1])},{projection:{owner:1}}):{owner:FALLBACK_GAME_OWNER_ID};
  if(!game)return reply({error:'Game not found.'},404);
  const [owner]=await gameOwners(db,[game]);
  const response=reply({creator:owner.creator,creatorId:owner.owner});
  return request.method==='HEAD'?new Response(null,response):response;
 });
}
