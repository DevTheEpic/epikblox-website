import {mountBuildDashboard} from './dashboard.js';
const $=id=>document.getElementById(id);
export async function buildAPI(path='',options={}) {
  const response=await fetch('/api/build/games'+path,{cache:'no-store',credentials:'same-origin',...options,headers:{'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(30000)});
  const data=await response.json().catch(()=>({error:response.status===404?'Build is not available for this account.':'Could not contact the server.'}));
  if(!response.ok){const error=Error(data.error||'Could not load your game.');error.code=data.code;error.status=response.status;throw error;}return data;
}
const id=new URL(location.href).searchParams.get('game');
if(id) {
  $('hub').hidden=true;$('builder').hidden=false;document.body.classList.add('building');
  try{const [{startBuild},game,user]=await Promise.all([import('/build/client.js'),buildAPI('/'+encodeURIComponent(id)),fetch('/api/me',{cache:'no-store'}).then(r=>r.json())]);await startBuild(game,user,buildAPI);}
  catch(error){$('loading-text').textContent=error.message;const back=document.createElement('a');back.href='/build';back.textContent='Return to Build';$('build-loading').append(back);}
} else {
  const dashboard=mountBuildDashboard($('build-dashboard'));
  addEventListener('pagehide',()=>dashboard.destroy(),{once:true});
  async function load(){
    try{const {games}=await buildAPI();$('hub-status').textContent=games.length?'Open a game to walk around and build.':'No games yet. Create your first game above.';
      const table=document.createElement('table');table.innerHTML='<thead><tr><th>Game</th><th>Bricks</th><th>Last saved</th><th></th></tr></thead>';const body=document.createElement('tbody');table.append(body);
      for(const game of games){const row=document.createElement('tr'),name=document.createElement('td'),link=document.createElement('a');link.href='/build?game='+game.id;link.textContent=game.name;name.append(link);const count=document.createElement('td');count.textContent=String(Math.max(0,game.partCount-2));const date=document.createElement('td');date.textContent=new Date(game.updatedAt).toLocaleString();const action=document.createElement('td'),open=document.createElement('a');open.href=link.href;open.className='button';open.textContent='Open';action.append(open);row.append(name,count,date,action);body.append(row);}
      $('game-list').replaceChildren(...(games.length?[table]:[]));
    }catch(error){$('hub-status').textContent=error.message;}
  }
  $('create-game').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;$('hub-status').textContent='Creating your game…';try{const game=await buildAPI('',{method:'POST',body:JSON.stringify({name:$('new-name').value})});location.href='/build?game='+game.id;}catch(error){$('hub-status').textContent=error.message;button.disabled=false;}});
  await load();
}
