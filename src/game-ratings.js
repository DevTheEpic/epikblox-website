import {GAMES} from '../epikblox-blank/public/game-definitions.js';
const games=new Set(Object.keys(GAMES));
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
let indexed=false;

export function ratingScore(likes,dislikes) {
  const total=likes+dislikes;
  return total?Math.ceil(10*likes/total):null;
}

async function readVote(request) {
  if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return null;
  const reader=request.body?.getReader();if(!reader)return null;
  let size=0,text='';const decoder=new TextDecoder();
  try {
    while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>128){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}
    const value=JSON.parse(text+decoder.decode());
    return value&&Object.keys(value).length===1&&Object.hasOwn(value,'vote')&&[1,-1,0].includes(value.vote)?value:null;
  }catch{return null;}finally{reader.releaseLock();}
}

export async function handleGameRatings(request,env,getSignedInUser,useDatabase) {
  const url=new URL(request.url),match=url.pathname.match(/^\/api\/games\/([a-z0-9-]+)\/rating\/?$/);
  const community=match&&/^community-([1-9][0-9]{0,14})$/.exec(match[1]);
  if(!match||!games.has(match[1])&&!community)return json({error:'Game not found.'},404);
  if(!['GET','POST'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, POST'}});
  let vote;
  if(request.method==='POST'){
    if(request.headers.get('Origin')!==url.origin)return json({error:'Forbidden.'},403);
    vote=await readVote(request);
    if(!vote)return json({error:'Choose Like, Dislike, or Remove vote.'},400);
  }
  try {
    const user=await getSignedInUser(request,env);
    if(request.method==='POST'&&!user)return json({error:'Please log in to rate this game.'},401);
    return await useDatabase(env,async database=>{
      if(community&&!await database.collection('publishedGames').findOne({placeId:Number(community[1])},{projection:{_id:1}}))return json({error:'Game not found.'},404);
      const ratings=database.collection('game_ratings');
      if(!indexed){await ratings.createIndex({gameId:1,vote:1},{name:'game_rating_totals'});indexed=true;}
      const gameId=match[1],key=user?gameId+':'+String(user._id):null;
      if(vote){
        const update={$set:{gameId,vote:vote.vote,updatedAt:new Date()}};
        // MongoDB's unique _id makes one record per game/account. A retry or
        // changing Like to Dislike updates the same vote instead of adding one.
        try{await ratings.updateOne({_id:key},update,{upsert:true});}
        catch(error){if(error.code!==11000)throw error;await ratings.updateOne({_id:key},update);}
      }
      const [totals,own]=await Promise.all([
        ratings.aggregate([{$match:{gameId,vote:{$in:[1,-1]}}},{$group:{_id:'$vote',count:{$sum:1}}}]).toArray(),
        key?ratings.findOne({_id:key},{projection:{vote:1}}):null
      ]);
      const likes=totals.find(row=>row._id===1)?.count||0,dislikes=totals.find(row=>row._id===-1)?.count||0;
      return json({gameId,likes,dislikes,total:likes+dislikes,score:ratingScore(likes,dislikes),myVote:own?.vote||0,canVote:Boolean(user)});
    });
  }catch(error){console.error('Game rating request failed:',error.name);return json({error:'Ratings could not load or save. Please try again.'},503);}
}

export async function handleRatingSummaries(request,env,useDatabase) {
  if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
  try{return await useDatabase(env,async database=>{
    const published=await database.collection('publishedGames').find({placeId:{$type:'number'}},{projection:{placeId:1}}).limit(1000).toArray();
    const ids=[...games,...published.map(game=>'community-'+game.placeId)];
    const rows=await database.collection('game_ratings').aggregate([
      {$match:{gameId:{$in:ids},vote:{$in:[1,-1]}}},
      {$group:{_id:'$gameId',likes:{$sum:{$cond:[{$eq:['$vote',1]},1,0]}},dislikes:{$sum:{$cond:[{$eq:['$vote',-1]},1,0]}}}}
    ]).toArray();
    const byId=new Map(rows.map(row=>[row._id,row]));
    const activity=await database.collection('gameStats').find({_id:{$in:ids}},{projection:{plays:1}}).toArray();
    const playsById=new Map(activity.map(row=>[row._id,Number.isSafeInteger(row.plays)&&row.plays>=0?row.plays:0]));
    return json({games:ids.map(id=>{const {likes=0,dislikes=0}=byId.get(id)||{};return {id,likes,dislikes,score:ratingScore(likes,dislikes),total:likes+dislikes,plays:playsById.get(id)||0};})});
  });}catch{return json({error:'Ratings are temporarily unavailable.'},503);}
}
