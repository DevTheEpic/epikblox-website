export function createAppealQueue({me,api,status,setBusy,isBusy}){
 const $=id=>document.getElementById(id),make=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
 const allowed=me.permissions.includes('unban');for(const id of ['appeals-section','appeals-link'])$(id).hidden=!allowed;
 let next=null,loading=false,generation=0;
 const date=value=>new Date(value).toLocaleString();
 const waiting=value=>{const hours=Math.floor((Date.now()-new Date(value).getTime())/3600000);return hours<1?'Less than an hour':hours<24?hours+' hours':Math.floor(hours/24)+' days '+hours%24+' hours';};
 async function action(row,kind,note){
  if(isBusy()||loading)return;
  if(['approve','deny'].includes(kind)&&(!note||note.trim().length<10)){status('Explain the decision in at least 10 characters.',true);return;}
  if(kind==='approve'&&!confirm('Approve this '+(row.kind==='ip'?'IP':'account')+' appeal and remove the reviewed restriction?'))return;
  if(kind==='deny'&&!confirm('Deny this appeal? The player will see your explanation.'))return;
  setBusy(true);status('Saving appeal…');
  try{await api('appeals/action',{id:row.id,action:kind,...(note?{note}: {})});await load();status('Appeal '+(kind==='claim'?'assigned to you':kind==='release'?'returned to the queue':kind==='approve'?'approved':'denied')+'.');}
  catch(error){status(error.message,true);}finally{setBusy(false);$('appeals-more').disabled=!next;}
 }
 function card(row){
  const article=make('article','');article.className='appeal-card'+(row.overdue?' appeal-overdue':'');
  const heading=make('h3',(row.kind==='ip'?'IP ban':'Account ban')+' · '+(row.username||'Guest'));
  const meta=make('p','Submitted '+date(row.createdAt)+' · '+(row.status==='open'?'Waiting '+waiting(row.createdAt):row.status));
  article.append(heading,meta);
  if(row.overdue)article.append(make('strong','Overdue: owner attention needed (48+ hours)'));
  if(row.playerId)article.append(make('p','Player #'+row.playerId));
  if(row.ban)article.append(make('p','Ban reason: '+row.ban.reason));
  const message=make('p',row.message);message.className='note';article.append(message);
  article.append(make('p',row.reviewer?'Assigned to '+row.reviewer:'Unassigned'));
  if(row.status!=='open'){article.append(make('p','Decision: '+row.decision),make('p','Reviewed '+date(row.decidedAt)));return article;}
  const buttons=make('div','');buttons.className='admin-actions';
  const button=(label,kind,note)=>{const b=make('button',label);b.type='button';b.onclick=()=>action(row,kind,note?.value);buttons.append(b);};
  if(!row.ownAssignment){if(!row.reviewerId||me.owner)button(row.reviewerId?'Reassign to me':'Assign to me','claim');}
  else{
   const label=make('label','Decision shown to the player'),note=make('textarea','');note.rows=3;note.minLength=10;note.maxLength=1000;note.id='decision-'+row.id;label.htmlFor=note.id;article.append(label,note);
   button('Approve & remove ban','approve',note);button('Deny appeal','deny',note);button('Release case','release');
  }
  article.append(buttons);return article;
 }
 async function load(more=false){
  if(!allowed)return;if(loading)return;
  loading=true;const revision=++generation;$('appeals-more').disabled=true;
  $('appeals-filter').disabled=$('appeals-kind').disabled=true;
  try{
   const query=new URLSearchParams({status:$('appeals-filter').value,kind:$('appeals-kind').value});if(more&&next)query.set('after',next);
   const data=await api('appeals?'+query);if(revision!==generation)return;
   next=data.next;$('appeals-link').textContent='Appeals ('+data.openCount+')';$('appeals-count').textContent=data.openCount+' open · '+data.overdueCount+' overdue';
   $('appeals-message').textContent=data.appeals.length?'Oldest submissions first. An uninvolved reviewer must decide each case.':'No appeals match this view.';
   if(!more)$('appeals-list').replaceChildren();$('appeals-list').append(...data.appeals.map(card));$('appeals-more').hidden=!next;
  }finally{loading=false;$('appeals-more').disabled=!next;$('appeals-filter').disabled=$('appeals-kind').disabled=isBusy();}
 }
 for(const id of ['appeals-filter','appeals-kind'])$(id).onchange=()=>load().catch(error=>status(error.message,true));
 $('appeals-more').onclick=()=>load(true).catch(error=>status(error.message,true));
 return ()=>load();
}
