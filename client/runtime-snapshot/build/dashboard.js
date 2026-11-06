export async function collaborationAPI(path,options={}){
  const response=await fetch('/api/build/'+path,{cache:'no-store',credentials:'same-origin',...options,headers:{'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>({error:'The Build server could not respond. Please retry.'}));
  if(!response.ok)throw Error(data.error||'Could not update editing access.');return data;
}
const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
const openLink=game=>{const a=node('a',game.name);a.href='/build?game='+encodeURIComponent(game.id);a.className='button';return a;};
export function mountBuildDashboard(host,{game=null}={}){
  const status=node('p');status.setAttribute('role','status');
  const requests=node('div'),outgoing=node('div'),shared=node('div'),team=node('div');
  const refreshButton=node('button','Refresh');refreshButton.type='button';
  host.replaceChildren(refreshButton,status);
  const heading=text=>{host.append(node('h3',text));};
  if(game?.canPublish){
    heading('Invite an editor');const form=node('form'),input=node('input'),submit=node('button','Invite');input.placeholder='Exact username';input.maxLength=20;input.required=true;input.setAttribute('aria-label','Username to invite');form.className='team-form';form.append(input,submit);host.append(form);
    form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await collaborationAPI('invite',{method:'POST',body:JSON.stringify({gameId:game.id,username:input.value.trim()})});input.value='';await load();status.textContent='Invite sent. They can accept it in Build.';}catch(error){status.textContent=error.message;}finally{submit.disabled=false;}};
  }
  if(game){heading('Editors');host.append(team);}
  heading('Invites & requests');host.append(requests);
  if(!game){
    heading('Shared with me');host.append(shared);
    heading('Request editing access');const find=node('form'),name=node('input'),search=node('button','Find games'),choices=node('select'),request=node('button','Request access');name.placeholder='Game owner’s username';name.required=true;name.maxLength=20;name.setAttribute('aria-label','Game owner username');choices.setAttribute('aria-label','Game to request editing access to');choices.hidden=request.hidden=true;request.type='button';find.className='team-form';find.append(name,search,choices,request);host.append(find);
    find.onsubmit=async e=>{e.preventDefault();search.disabled=true;try{const data=await collaborationAPI('requestable?username='+encodeURIComponent(name.value));choices.replaceChildren();for(const game of data.games){const option=node('option',game.name);option.value=game.id;choices.append(option);}choices.hidden=request.hidden=!data.games.length;status.textContent=data.games.length?'Choose a game to request access.':'This player has no published games.';}catch(error){status.textContent=error.message;}finally{search.disabled=false;}};
    request.onclick=async()=>{request.disabled=true;try{await collaborationAPI('request',{method:'POST',body:JSON.stringify({gameId:choices.value})});await load();status.textContent='Request sent to the game owner.';}catch(error){status.textContent=error.message;}finally{request.disabled=false;}};
  }
  heading('Pending replies');host.append(outgoing);
  let disposed=false,loading=false;
  async function load(){
    if(disposed||loading)return;loading=true;refreshButton.disabled=true;
    try{
      const data=await collaborationAPI('dashboard');if(disposed)return;
      document.getElementById('create-game-panel')?.toggleAttribute('hidden',!data.canCreate);
      requests.replaceChildren();
      for(const invitation of data.incoming){
        const row=node('div');row.className='team-row';row.append(node('span',invitation.kind==='invite'?invitation.senderName+' invited you to edit '+invitation.gameName:invitation.senderName+' requested access to '+invitation.gameName));
        for(const accept of [true,false]){const button=node('button',accept?'Accept':'Decline');button.type='button';button.onclick=async()=>{button.disabled=true;try{const result=await collaborationAPI('invitations/'+encodeURIComponent(invitation.id)+'/respond',{method:'POST',body:JSON.stringify({accept})});await load();status.textContent=accept?'Editing access granted.':'Declined.';if(result.accepted&&invitation.kind==='invite'){status.append(' ',openLink({id:result.gameId,name:'Open '+invitation.gameName}));}}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};row.append(button);}requests.append(row);
      }
      if(!data.incoming.length)requests.append(node('p','No new invites or requests.'));
      shared.replaceChildren();for(const game of data.shared){const row=node('div');row.className='team-row';row.append(openLink(game),node('span','by '+(game.creator||'the owner')));shared.append(row);}if(!data.shared.length)shared.append(node('p','Games shared with you appear here.'));
      outgoing.replaceChildren();for(const invite of data.outgoing)outgoing.append(node('p',invite.gameName+' · Waiting for '+invite.recipientName));if(!data.outgoing.length)outgoing.append(node('p','No pending replies.'));
      if(game){const data=await collaborationAPI('games/'+game.id+'/team');if(disposed)return;team.replaceChildren();for(const person of data.people){const row=node('div');row.className='team-row';row.append(node('span',person.username+(person.owner?' · Owner':'')));if(data.canManage&&!person.owner){const button=node('button','Remove');button.onclick=async()=>{button.disabled=true;try{await collaborationAPI('games/'+game.id+'/remove-editor',{method:'POST',body:JSON.stringify({playerId:person.playerId})});await load();}catch(error){status.textContent=error.message;}};row.append(button);}team.append(row);}}
    }catch(error){status.textContent=error.message;}finally{loading=false;refreshButton.disabled=false;}
  }
  refreshButton.onclick=load;load();const timer=setInterval(()=>{if(!document.hidden&&!host.closest('[hidden]'))load();},15000);
  return {refresh:load,destroy(){disposed=true;clearInterval(timer);}};
}
