export function renderProfileStats(page,stats){
 for(const field of ['kos','wipeouts','plays','friends','score']){
  const node=page.getElementById('profile-'+field);if(!node)continue;
  const value=stats?.[field];
  node.textContent=Number.isSafeInteger(value)&&value>=0?value.toLocaleString()+(field==='score'?'/100':''):'Unavailable';
 }
}
