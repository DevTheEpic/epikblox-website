// Populate the website's ban-page markup from the authenticated account API.
const status=document.getElementById('native-ban-status'),main=document.querySelector('main');
try{
 const response=await fetch('/api/me',{credentials:'same-origin',cache:'no-store'}),data=await response.json();
 if(!data.banned){if(!response.ok)throw Error();location.replace(data.loggedIn?'/home':'/login');}
 else{
  const ban=data.ban||{},values=main.querySelectorAll('dd');main.querySelector('h1').textContent='Account restricted';main.querySelector('p')?.remove();
  const note=main.querySelector('p');if(note)note.textContent='This account or its network is restricted. You cannot play while this restriction is active.';
  values[0].textContent=ban.issuedAt?new Date(ban.issuedAt).toUTCString():'Unavailable';values[1].textContent=ban.reason||'Account restricted';values[2].textContent=ban.note||'No additional note.';values[3].textContent=ban.expiresAt?'Available after '+new Date(ban.expiresAt).toUTCString():'Permanent restriction';
  main.style.display='';status.remove();
 }
}catch{status.textContent='Your account status could not load. Reconnect and refresh this page.';}
