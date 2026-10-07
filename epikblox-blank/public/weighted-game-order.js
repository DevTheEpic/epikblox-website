export function gameBrowseWeight({score=null,total=0,plays=0}={}){
 total=Number.isSafeInteger(total)&&total>=0?total:0;
 plays=Number.isSafeInteger(plays)&&plays>=0?plays:0;
 const rating=Number.isFinite(score)?Math.max(0,Math.min(10,score)):5;
 const smoothed=5+(rating-5)*total/(total+5);
 return 1+smoothed/2+Math.log1p(plays);
}

// An exponential race samples a weighted order without replacing any game.
// Every game remains discoverable, including games with no plays or ratings.
export function weightedGameOrder(items,stats=item=>item,random=Math.random){
 return items.map(item=>({item,key:-Math.log(Math.max(Number.MIN_VALUE,Math.min(1-Number.EPSILON,random())))/gameBrowseWeight(stats(item))}))
  .sort((a,b)=>a.key-b.key).map(row=>row.item);
}
