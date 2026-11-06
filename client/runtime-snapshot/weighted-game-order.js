export function gameBrowseWeight({score=null,total=0,plays=0}={}){
 total=Number.isSafeInteger(total)&&total>=0?total:0;
 plays=Number.isSafeInteger(plays)&&plays>=0?plays:0;
 const rating=Number.isFinite(score)?Math.max(0,Math.min(10,score)):5;
 const smoothed=5+(rating-5)*total/(total+5);
 return 1+smoothed/2+Math.log1p(plays);
}

// Active rooms always lead. Ratings use both likes and dislikes; prior votes
// avoid letting a single new like outrank an established game by itself.
export function rankedGameOrder(items,stats=item=>item,{alphabetical=false}={}) {
 const rows=items.map(item=>{const value=stats(item)||{};return {item,value,
   online:Number.isSafeInteger(value.online)&&value.online>0?value.online:0,
   weight:gameBrowseWeight(Number.isFinite(value.likes)&&Number.isFinite(value.dislikes)?{
     ...value,total:value.likes+value.dislikes,score:value.likes+value.dislikes?10*value.likes/(value.likes+value.dislikes):null
   }:value),id:String(value.id||value.name||''),name:String(value.name||value.id||'')};});
 rows.sort((a,b)=>b.online-a.online||(alphabetical?a.name.localeCompare(b.name):b.weight-a.weight||((b.value.plays||0)-(a.value.plays||0)))||a.id.localeCompare(b.id));
 return rows.map(row=>row.item);
}
export function gamePage(items,page=1,size=8) {
 const pages=Math.max(1,Math.ceil(items.length/size));
 page=Math.max(1,Math.min(pages,Math.floor(Number(page))||1));
 return {page,pages,items:items.slice((page-1)*size,page*size),total:items.length};
}
