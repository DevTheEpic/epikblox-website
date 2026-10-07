import {requireUser} from '/site.js';
import {paintAvatar} from '/avatars.js';
import {api} from '/pages/community.js';
const el=id=>document.getElementById(id);let rows=[],cursor=null,busy=false;
function paint(){
  for(const [state,id] of [['friends','friends'],['incoming','incoming'],['outgoing','outgoing']]){
    const list=el(id+'-list'),items=rows.filter(row=>row.relationship===state);list.replaceChildren();el(id+'-count').textContent='('+items.length+')';
    if(!items.length){const empty=document.createElement('p');empty.className='friends-empty';empty.textContent=state==='friends'?'Find a player in Members and choose Add Friend!':state==='incoming'?'You have no friend requests.':'You have no sent requests.';list.append(empty);}
    for(const row of items){
      const p=row.player,card=document.createElement('article');card.className='friend-card';const link=document.createElement('a');link.href='/users/'+p.playerId;const img=document.createElement('img');img.alt=p.username+"'s character";img.width=90;img.height=130;const name=document.createElement('strong');name.textContent=p.username;link.append(img,name);card.append(link);
      paintAvatar(img,p.bodyColors,p.username,p.material,p.equippedItems,p.face);
      for(const [action,title] of state==='friends'?[['remove','Remove Friend']]:state==='incoming'?[['accept','Accept'],['decline','Decline']]:[['cancel','Cancel Request']]){
        const button=document.createElement('button');button.textContent=title;button.onclick=async()=>{
          if(busy)return;busy=true;button.disabled=true;
          try{await api('/api/friends',{action,playerId:p.playerId,requestId:row.requestId});await load(false);el('status').textContent=title+' completed.';}catch(error){el('status').textContent=error.message;}finally{busy=false;button.disabled=false;}
        };card.append(button);
      }list.append(card);
    }
  }el('friends-more').hidden=!cursor;
}
async function load(more){const data=await api('/api/friends'+(more&&cursor?'?after='+encodeURIComponent(cursor):''));rows=more?[...rows,...data.items]:data.items;cursor=data.nextCursor;paint();el('friend-content').hidden=false;el('status').textContent='';}
el('friends-more').onclick=async()=>{if(busy)return;busy=true;try{await load(true);}catch(error){el('status').textContent=error.message;}finally{busy=false;}};
try{if(await requireUser())await load(false);}catch(error){el('status').textContent=error.message;}
