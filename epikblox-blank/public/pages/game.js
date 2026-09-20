import {watchGameActivity,ratingFace} from '/game-activity.js?v=1';
const stopActivity=watchGameActivity();addEventListener('pagehide',stopActivity,{once:true});
const panel=document.getElementById('game-rating'),game=panel.dataset.game;
const like=document.getElementById('like'),dislike=document.getElementById('dislike'),remove=document.getElementById('remove-vote'),retry=document.getElementById('rating-retry'),status=document.getElementById('rating-status');
let busy=false,loaded=false,canVote=false;
function controls(){for(const button of [like,dislike,remove])button.disabled=busy||!loaded||!canVote;retry.disabled=busy;}
function show(data){
  loaded=true;canVote=data.canVote;
  document.getElementById('rating-score').textContent=data.score===null?'Not rated yet':data.score+'/10';
  document.getElementById('like-count').textContent=String(data.likes);document.getElementById('dislike-count').textContent=String(data.dislikes);
  document.getElementById('vote-count').textContent=data.total+' '+(data.total===1?'vote':'votes');
  like.setAttribute('aria-pressed',String(data.myVote===1));dislike.setAttribute('aria-pressed',String(data.myVote===-1));remove.hidden=!data.myVote;
  document.getElementById('rating-login').hidden=canVote;
  const faces=document.getElementById('rating-faces');faces.replaceChildren();
  const image=new Image(20,20);image.src='/assets/classic-site/rating-'+ratingFace(data.score)+'.gif';image.alt='';faces.append(image);
  retry.hidden=true;
}
async function request(vote){
  if(busy)return;busy=true;controls();status.textContent=vote===undefined?'Loading ratings…':'Saving your vote…';
  try{
    const response=await fetch('/api/games/'+game+'/rating',{cache:'no-store',signal:AbortSignal.timeout(20000),...(vote===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({vote})})});
    const data=await response.json();
    if(!response.ok){if(response.status===401){canVote=false;document.getElementById('rating-login').hidden=false;}throw new Error(data.error||'Could not load ratings.');}
    show(data);status.textContent=vote===undefined?'':vote===0?'Your vote was removed.':'Your vote was saved.';
  }catch(error){status.textContent=error.message||'Could not load ratings.';retry.hidden=false;}
  finally{busy=false;controls();}
}
like.onclick=()=>request(1);dislike.onclick=()=>request(-1);remove.onclick=()=>request(0);retry.onclick=()=>request();
request();
