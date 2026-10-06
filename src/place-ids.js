const SEQUENCE='published-place-ids-v1';
const options={readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000};
export const placeSlug=name=>String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'game';
export const placeURL=game=>`/games/${game.placeId}/${placeSlug(game.name)}`;
export const placeGameId=game=>`community:${game.placeId}:${game.revision||1}`;
export async function ensurePlaceIds(db){
 const games=db.collection('publishedGames'),counters=db.collection('counters');
 if((await counters.findOne({_id:SEQUENCE}))?.ready&&!await games.findOne({placeId:{$exists:false}},{projection:{_id:1}}))return;
 await games.createIndex({placeId:1},{name:'unique_place_id',unique:true,partialFilterExpression:{placeId:{$type:'number'}}});
 try{await counters.updateOne({_id:SEQUENCE},{$setOnInsert:{value:0,ready:false}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const session=db.client.startSession();
 try{await session.withTransaction(async()=>{
  const counter=await counters.findOneAndUpdate({_id:SEQUENCE},{$inc:{revision:1}},{session,returnDocument:'after'});
  const highest=await games.find({placeId:{$type:'number'}},{session,projection:{placeId:1}}).sort({placeId:-1}).limit(1).toArray();
  let value=Math.max(counter.value,highest[0]?.placeId||0);
  const missing=await games.find({placeId:{$exists:false}},{session,projection:{_id:1}}).sort({publishedAt:1,_id:1}).toArray();
  for(const game of missing){if(!Number.isSafeInteger(++value))throw Error('Place number limit reached.');await games.updateOne({_id:game._id,placeId:{$exists:false}},{$set:{placeId:value}},{session});}
  await counters.updateOne({_id:SEQUENCE},{$set:{value,ready:true}},{session});
 },options);}finally{await session.endSession();}
}
export async function nextPlaceId(db,session){
 const counter=await db.collection('counters').findOneAndUpdate({_id:SEQUENCE},{$inc:{value:1}},{session,returnDocument:'after'});
 if(!Number.isSafeInteger(counter.value)||counter.value<1)throw Error('Invalid place number.');return counter.value;
}
