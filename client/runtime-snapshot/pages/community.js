export const $=id=>document.getElementById(id);
export function element(tag,className,text) {
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined)node.textContent=text;
  return node;
}
export function playerLink(player,className='') {
  const link=element(player.playerId?'a':'span',className,player.username);
  if(player.playerId)link.href='/users/'+player.playerId;
  return link;
}
export function icon(name) {
  const image=new Image();image.src='/assets/community/'+name+'.gif';image.alt='';image.className='community-icon';
  return image;
}
export async function api(path,body,signal) {
  const response=await fetch(path,{cache:'no-store',signal:signal||AbortSignal.timeout(30000),
    ...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if(response.status===401){location.replace('/login');throw new Error('Please log in.');}
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(data.error||'Could not load this page. Please try again.'),{status:response.status});
  return data;
}
export function time(value) {
  const node=element('time');const date=new Date(value);
  if(value&&!Number.isNaN(date.getTime())){
    node.dateTime=date.toISOString();
    node.textContent=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(date);
  }else node.textContent='Date unavailable';
  return node;
}
