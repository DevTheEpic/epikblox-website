export async function setupDiscordSettings(){
  const root=document.getElementById('discord-settings');if(!root)return;
  const status=root.querySelector('[data-discord-status]'),message=root.querySelector('[data-discord-message]'),form=root.querySelector('form'),button=root.querySelector('button'),password=root.querySelector('[name="password"]'),factor=root.querySelector('[name="code"]'),browser=root.querySelector('[data-discord-browser]');
  const isApp=Boolean(document.documentElement.dataset.epikApp);let linked=false,required=false;
  const notices={connected:'Discord connected successfully.',cancelled:'Discord connection cancelled. Your previous settings have not changed.',expired:'This connection expired or was opened in a different browser. Start again here.',in_use:'This Discord identity is already associated with another EpikBlox account. Contact @dev_epic on Discord for help.',unavailable:'Discord could not complete the connection. Please try again later.',banned:'Linking cannot remove an active ban. You can appeal at /appeals.',policy:'Agree to the updated Terms first.',browser:'Connect here, then return to the app. If this opened inside the app, open the EpikBlox Account page in your web browser.'};
  message.textContent=notices[new URLSearchParams(location.search).get('discord')]||'';
  if(location.hash==='#discord-settings'||new URLSearchParams(location.search).has('discord'))root.open=true;
  async function refresh(){
    const response=await fetch('/api/account/discord',{cache:'no-store',signal:AbortSignal.timeout(15000)}),data=await response.json();if(!response.ok)throw Error(data.error||'Could not load Discord settings.');
    linked=Boolean(data.discord);required=data.discordRequired;
    root.querySelector('[data-discord-summary]').textContent=linked?'Connected':'Not connected';
    status.textContent=linked?'Connected as '+data.discord.username+'.':required?'Games and forum posting are suspended until Discord is connected.':data.discordAvailable?'Connect Discord before the requirement is enabled.':'Discord linking is waiting for site setup. Enforcement is not active yet.';
    if(required&&!linked&&!data.discordAvailable)status.textContent+=' Linking is temporarily unavailable; please try later or contact support.';
    factor.closest('label').hidden=!data.twoFactorEnabled;
    button.textContent=linked?'Disconnect Discord':'Connect Discord';
    form.hidden=!linked&&(isApp||!data.discordAvailable);
    browser.hidden=!isApp||linked||!data.discordAvailable;
    root.querySelector('[data-discord-disconnect-note]').hidden=!linked;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!form.reportValidity())return;
    if(linked&&!confirm('Disconnect Discord? '+(required?'Games and forum posting will be suspended until you reconnect. ':'')+'Existing bans and the identity association used for ban enforcement remain.'))return;
    button.disabled=true;message.textContent='';
    try{
      const response=await fetch('/api/account/discord/'+(linked?'unlink':'start'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:password.value,code:factor.value}),signal:AbortSignal.timeout(20000)});password.value='';factor.value='';
      const data=await response.json();if(!response.ok)throw Error(data.error||'Please try again.');
      if(data.url){const url=new URL(data.url);if(url.origin!=='https://discord.com'||url.pathname!=='/oauth2/authorize')throw Error('Invalid authorization address.');location.assign(url.href);return;}
      message.textContent='Discord disconnected. You can connect a different account now.';await refresh();
    }catch(error){message.textContent=error.message;}finally{button.disabled=false;}
  });
  window.addEventListener('focus',()=>refresh().catch(()=>{}));window.addEventListener('epik:policy-accepted',()=>refresh().catch(()=>{}));
  await refresh().catch(error=>{status.textContent=error.message;});
}
