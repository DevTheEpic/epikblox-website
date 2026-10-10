export function createReportQueue({me,api,status,setBusy,isBusy}){
 const $=id=>document.getElementById(id),make=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
 const allowed=me.permissions.some(p=>['ban','kick','history'].includes(p));for(const id of ['reports-section','reports-link'])$(id).hidden=!allowed;
 let next=null,loading=false;
 async function load(more=false){
  if(!allowed||loading)return;loading=true;$('reports-more').disabled=true;
  try{
   const data=await api('player-reports'+(more&&next?'?after='+encodeURIComponent(next):''));next=data.next;
   if(!more)$('reports-list').replaceChildren();
   for(const row of data.reports){
    const article=make('article','');article.className='appeal-card';article.append(make('h3',row.username+' · '+row.reason),make('p','Reported by '+row.reporter+' · '+new Date(row.createdAt).toLocaleString()),make('p','Game: '+(row.gameId||'Unknown')));
    const note=make('p',row.note||'No additional description.');note.className='note';article.append(note);
    const profile=make('a','View player profile');profile.href='/users/'+row.playerId;profile.target='_blank';profile.rel='noopener';article.append(profile);
    if(data.canResolve){const resolve=make('button','Mark reviewed');resolve.type='button';resolve.onclick=async()=>{if(isBusy()||loading)return;setBusy(true);try{await api('player-reports',{id:row.id,action:'resolve'});await load();status('Report marked reviewed.');}catch(error){status(error.message,true);}finally{setBusy(false);$('reports-more').disabled=!next;}};article.append(resolve);}
    $('reports-list').append(article);
   }
   $('reports-message').textContent=$('reports-list').children.length?'Oldest reports first. Review the evidence before taking action.':'No reports waiting for review.';$('reports-more').hidden=!next;
  }finally{loading=false;$('reports-more').disabled=!next;}
 }
 $('reports-more').onclick=()=>load(true).catch(error=>status(error.message,true));return ()=>load();
}
