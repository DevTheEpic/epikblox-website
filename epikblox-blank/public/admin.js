const $=id=>document.getElementById(id);
let me,target,busy=false;
const status=(message,error=false)=>{$('status').textContent=message;$('status').className=error?'error':'';};
async function api(path,body){
 const response=await fetch('/api/admin/'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},cache:'no-store',signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(data.banned){location.replace('/banned');throw new Error('Account banned.');}if(!response.ok)throw new Error(data.error||'Request failed.');return data;
}
async function history(){if(!me.permissions.includes('history'))return;const {records}=await api('history');$('history').replaceChildren(...records.map(row=>{const li=document.createElement('li');li.textContent=new Date(row.createdAt).toLocaleString()+' — '+row.actorName+': '+row.action+' — '+row.targetName+(row.reason?' — '+row.reason:'')+(row.permissions?' ('+row.permissions.join(', ')+')':'');return li;}));}
async function staff(){if(!me.owner)return;const data=await api('staff');$('staff').replaceChildren(...data.staff.map(user=>{const li=document.createElement('li');li.textContent=user.username+' (#'+user.playerId+') — '+(user.owner?'Owner':user.permissions.join(', ')||'Suspended');return li;}));}
function show(user){
 target=user;$('account').hidden=false;$('account-name').textContent=user.username+' (#'+user.playerId+')';
 $('account-state').textContent=user.ban?'Banned: '+user.ban.reason+(user.ban.expiresAt?' — until '+new Date(user.ban.expiresAt).toLocaleString():' — permanent'):'Account active';
 const protectedAccount=user.owner||user.username===me.username||!me.owner&&user.permissions.length>0;
 $('ban-form').hidden=protectedAccount||!me.permissions.includes('ban');$('unban').hidden=protectedAccount||!user.ban||!me.permissions.includes('unban');$('kick').hidden=protectedAccount||!!user.ban||!me.permissions.includes('kick');$('permissions-form').hidden=!me.owner||protectedAccount;
 for(const input of $('permission-options').querySelectorAll('input'))input.checked=user.permissions.includes(input.value);
}
async function action(action,extra={}){
 if(busy||!target)return;
 const chosen=target.playerId;
 if(!confirm(action==='ban'?'Ban '+target.username+' and block game access?':action==='permissions'?'Save admin permissions for '+target.username+'?':action==='unban'?'Remove the ban for '+target.username+'?':'Remove '+target.username+' from their current game?'))return;
 busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);status('Saving...');
 try{await api('action',{action,playerId:chosen,...extra});show((await api('users?q='+chosen)).user);await Promise.all([history(),staff()]);status('Saved.');}
 catch(error){status(error.message,true);}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
$('search').addEventListener('submit',async event=>{event.preventDefault();if(busy)return;status('Finding account...');target=null;$('account').hidden=true;try{show((await api('users?q='+encodeURIComponent($('query').value.trim()))).user);status('');}catch(error){status(error.message,true);}});
$('ban-form').addEventListener('submit',event=>{event.preventDefault();action('ban',{reason:$('reason').value,note:$('note').value,duration:Number($('duration').value)});});
$('permissions-form').addEventListener('submit',event=>{event.preventDefault();action('permissions',{permissions:[...$('permission-options').querySelectorAll('input:checked')].map(input=>input.value)});});
$('unban').onclick=()=>action('unban');$('kick').onclick=()=>action('kick');$('refresh-history').onclick=()=>history().catch(error=>status(error.message,true));
try{
 me=await api('me');$('identity').textContent='Signed in as '+me.username+(me.owner?' — Owner':'');
 for(const [value,label] of [['ban','Ban accounts'],['unban','Remove bans'],['kick','Remove players from a game'],['history','View moderation history']]){const input=document.createElement('input');input.type='checkbox';input.value=value;const row=document.createElement('label');row.append(input,label);$('permission-options').append(row);}
 $('staff-section').hidden=!me.owner;$('history-section').hidden=!me.permissions.includes('history');await Promise.all([staff(),history()]);status('');
}catch(error){status(error.message,true);$('search').hidden=true;}
