// Public metadata only. The existing handlers retain moderation and visibility rules.
export const officialGames115 = [
 ['crossroads','Crossroads'],['terrian-test','Terrian Test'],['doomspire','Doomspire'],['fencing','Fencing'],
 ['midnight-sword-fight','Midnight Sword Fight'],['moon-falling','Moon Falling'],['speeding-wall','Speeding Wall'],['teapots-of-doom','Teapots of Doom']
].map(([gameId,name])=>({gameId,name,creator:'EpikBlox',url:'/games/'+gameId}));
export function rankedGames115(games,q){
 const needle=q.toLowerCase();
 return games.filter(g=>String(g.name).toLowerCase().includes(needle)).sort((a,b)=>{
  const x=a.name.toLowerCase(),y=b.name.toLowerCase();
  return Number(y===needle)-Number(x===needle)||Number(y.startsWith(needle))-Number(x.startsWith(needle))||x.localeCompare(y);
 }).slice(0,8);
}
export async function search115(request,fetchAPI){
 if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
 const q=(new URL(request.url).searchParams.get('q')||'').trim();
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(q.length>80)return reply({error:'Search is too long.'},400);
 if(q.length<2)return reply({players:[],games:[]});
 async function read(path){try{const r=await fetchAPI(new Request(new URL(path,request.url),{headers:request.headers,signal:request.signal}));return r.ok?await r.json():null;}catch{return null;}}
 const [members,community]=await Promise.all([
  /^[a-z0-9_]{2,20}$/i.test(q)?read('/api/members?sort=name&q='+encodeURIComponent(q)):Promise.resolve({members:[]}),
  read('/api/community-games')
 ]);
 const players=(members?.members||[]).slice(0,6).map(p=>({playerId:p.playerId,username:p.username,url:'/users/'+p.playerId,headshot:'/api/avatar-image?user='+encodeURIComponent(p.username)+'&view=headshot&format=png'}));
 return reply({players,games:rankedGames115([...officialGames115,...(community?.games||[])],q),partial:!members||!community});
}
