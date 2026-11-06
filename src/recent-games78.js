import {GAMES} from '../epikblox-blank/public/game-definitions.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {placeURL} from './place-ids.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});

export async function recentGameCards(db,history){
 const ids=history.map(row=>/^community-([1-9][0-9]{0,14})$/.exec(row._id)?.[1]).filter(Boolean).map(Number);
 const places=ids.length?await db.collection('publishedGames').find({placeId:{$in:ids}},{projection:{placeId:1,name:1,owner:1,revision:1}}).toArray():[];
 const community=new Map(places.map(g=>['community-'+g.placeId,g])),seen=new Set(),games=[];
 for(const row of [...history].sort((a,b)=>new Date(b.lastPlayedAt)-new Date(a.lastPlayedAt)||String(a._id).localeCompare(String(b._id)))){
  const id=row._id;if(seen.has(id))continue;seen.add(id);
  let card;
  if(Object.hasOwn(GAMES,id))card={id,name:GAMES[id].name,url:'/games/'+id+'/',thumbnail:'/assets/places/'+id+'.png?v=3'};
  else {const game=community.get(id);if(!game)continue;card={id,name:game.name,url:placeURL(game),thumbnail:'/api/community-games/'+game.placeId+'/thumbnail?camera=3&revision='+(game.revision||1)};}
  games.push({...card,lastPlayedAt:new Date(row.lastPlayedAt).toISOString()});if(games.length===5)break;
 }
 return games;
}
export async function handleRecentGames(request,env,getUser,useDatabase){
 if(request.method!=='GET')return reply({error:'Use GET.'},405);
 const user=await getUser(request,env);if(!user)return reply({error:'Log in to see recent games.'},401);
 return useDatabase(env,async db=>{
  const events=db.collection('statsEvents');
  await ensureDatabaseSetup(db,'recent-games78',()=>events.createIndex({userId:1,kind:1,createdAt:-1},{name:'recent_player_games78'}));
  // These events are signed by the game server after a successful join.
  // Opening a game page or a failed connection never changes the ordering.
  const history=await events.aggregate([
   {$match:{userId:String(user._id),kind:'play'}},
   {$group:{_id:'$gameId',lastPlayedAt:{$max:'$createdAt'}}},
   {$sort:{lastPlayedAt:-1,_id:1}},{$limit:50}
  ],{maxTimeMS:2500}).toArray();
  return reply({games:await recentGameCards(db,history)});
 });
}

export function recentHomeHTML(html,path){
 if(!/^\/(?:new(?:\/home)?|home)?(?:\/|\/index\.html)?$/.test(path))return html;
 html=html.replace(/(<div\b[^>]*id="recently-visited-places"[^>]*>)([\s\S]*?)(<ul\b[^>]*>)[\s\S]*?<\/ul>/i,
  (_,open,heading)=>open+heading.replace(/Featured Games/i,'Recent Games')+'<ul class="hlist game-cards recent-games78" id="recent-games78"><li class="container-empty">Loading recent games…</li></ul>');
 return html.replace(/<section\b[^>]*class="home-featured"[^>]*>[\s\S]*?<\/section>/i,'<section class="home-featured"><h2>Recent Games</h2><ul class="recent-games78" id="recent-games78"><li class="container-empty">Loading recent games…</li></ul></section>');
}
