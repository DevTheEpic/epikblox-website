const count=value=>Number.isSafeInteger(value)&&value>=0?value:0;
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

export function profileScore({friends=0,plays=0,kos=0,wipeouts=0}={}){
 friends=count(friends);plays=count(plays);kos=count(kos);wipeouts=count(wipeouts);
 const community=20*(1-Math.exp(-friends/15)),activity=25*(1-Math.exp(-plays/50)),combat=35*(1-Math.exp(-kos/100));
 const survival=kos+wipeouts?20*kos/(kos+wipeouts):0;
 return Math.max(0,Math.min(100,Math.round(community+activity+combat+survival)));
}

export async function readPlayerStats(database,user){
 const [totals,friends]=await Promise.all([
  database.collection('playerStats').findOne({_id:String(user._id)},{projection:{kos:1,wipeouts:1,plays:1}}),
  user.playerId?database.collection('friendships').countDocuments({members:user.playerId,status:'accepted'}):0
 ]);
 const stats={kos:count(totals?.kos),wipeouts:count(totals?.wipeouts),plays:count(totals?.plays),friends:count(friends)};
 return {...stats,score:profileScore(stats)};
}

export async function handleAccountStats(request,env,getUser,useDatabase){
 if(request.method!=='GET')return reply({error:'Use GET.'},405);
 const user=await getUser(request,env);if(!user)return reply({error:'Log in to view your profile stats.'},401);
 return useDatabase(env,async database=>reply({stats:await readPlayerStats(database,user)}));
}
