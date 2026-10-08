import {getSession,setNames} from '/site.js';
import {paintAvatar} from '/avatars.js';
const links=document.getElementById('home-links');
const memberLinks=links.innerHTML;
links.innerHTML='<a class="button" href="/login">Log In</a><a href="/signup">Create an Account</a><a href="/games">Browse Games</a>';
try {
 const user=await getSession();
 if(user.loggedIn){
  links.innerHTML=memberLinks;
  const name=document.createElement('span');name.dataset.username='';
  document.querySelector('.welcome').replaceChildren('Hello, ',name,'!');
  setNames(user);document.getElementById('home-avatar').hidden=false;
  paintAvatar(document.getElementById('avatar'),user.data?.bodyColors,user.username,user.data?.avatarMaterial,user.data?.equippedItems,user.data?.face);
 }
} catch(error){
 const status=document.getElementById('status');status.hidden=false;status.textContent=error.message;
}
