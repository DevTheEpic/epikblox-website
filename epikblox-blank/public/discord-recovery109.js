const $=id=>document.getElementById(id);
async function api(path,body){
 const response=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(25000),...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Error(data.error||'The request could not be completed. Please try again.');return data;
}
const section=$('discord-recovery109');
if(section){
 const find=$('discord-recovery-find109'),name=$('discord-recovery-name109'),findButton=$('discord-recovery-find-button109'),send=$('discord-recovery-send109'),status=$('discord-recovery-status109');
 let available=false,busy=false,ticket=null,revision=0;
 const render=()=>{findButton.disabled=busy||!available;send.disabled=busy||!ticket;send.hidden=!ticket;name.disabled=busy;};
 const syncRoute=()=>{section.hidden=new URLSearchParams(location.hash.slice(1)).has('token');};
 addEventListener('hashchange',syncRoute);syncRoute();
 api('/api/password-reset/discord/status').then(data=>{
  available=data.available===true;status.textContent=available?'Enter your EpikBlox username to find the linked Discord account.':'Discord recovery is not available yet. Use email recovery or contact staff.';render();
 }).catch(()=>{status.textContent='Discord recovery could not be checked. Use email recovery or try again later.';render();});
 name.addEventListener('input',()=>{revision++;ticket=null;send.textContent='Send Link';render();});
 find.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!available)return;const current=++revision;busy=true;ticket=null;render();status.textContent='Finding linked Discord…';
  try{const result=await api('/api/password-reset/discord/lookup',{username:name.value});if(current!==revision)return;
   ticket=result.ticket;send.textContent='Send Link to '+result.maskedUsername;status.textContent='The link will be sent only to this account’s verified Discord connection.';
  }catch(error){status.textContent=error.message;}finally{busy=false;render();}
 });
 send.addEventListener('click',async()=>{
  if(busy||!ticket)return;busy=true;render();status.textContent='Sending reset link…';
  try{const result=await api('/api/password-reset/discord/request',{ticket});status.textContent=result.message;}
  catch(error){status.textContent=error.message;}
  finally{ticket=null;busy=false;render();}
 });
}
if($('discord-recovery-admin109')){
 const form=$('recovery-bot-form109'),status=$('recovery-bot-status109'),feedback=$('recovery-bot-feedback109'),token=$('recovery-bot-token109'),password=$('recovery-bot-password109'),code=$('recovery-bot-code109');
 let state=null,busy=false;
 function render(){
  $('recovery-bot-save109').disabled=busy||!state;$('recovery-bot-disable109').disabled=busy||!state?.configured;$('recovery-bot-refresh109').disabled=busy;
  status.textContent=state?(state.configured?'Connected bot: '+state.bot.username:'Discord recovery is not configured. Save a bot token to enable it.'):'Bot status could not be verified.';
  if(state?.applicationId)$('recovery-bot-portal109').href='https://discord.com/developers/applications/'+state.applicationId+'/bot';
  $('recovery-bot-invite109').hidden=!state?.bot;
  if(state?.bot)$('recovery-bot-invite109').href='https://discord.com/oauth2/authorize?client_id='+state.bot.id+'&scope=bot&permissions=0';
 }
 async function load(){if(busy)return;busy=true;render();try{state=await api('/api/admin/discord-recovery');feedback.textContent='';}catch(error){state=null;feedback.textContent=error.message;}finally{busy=false;render();}}
 async function save(action){
  if(busy||!state||!form.reportValidity())return;
  if(action==='save'&&!token.value.trim()){feedback.textContent='Paste the Discord bot token first.';return;}
  busy=true;render();feedback.textContent='Verifying and saving…';
  try{state=await api('/api/admin/discord-recovery',{action,revision:state.revision,token:token.value,password:password.value,code:code.value});feedback.textContent=state.configured?'Bot saved. Add it to your server so linked accounts can receive DMs.':'Discord recovery is disabled.';}
  catch(error){feedback.textContent=error.message;}
  finally{token.value='';password.value='';code.value='';busy=false;render();}
 }
 form.addEventListener('submit',e=>{e.preventDefault();save('save');});$('recovery-bot-disable109').addEventListener('click',()=>save('disable'));
 $('recovery-bot-refresh109').addEventListener('click',load);$('refresh-dashboard')?.addEventListener('click',load);load();
}
