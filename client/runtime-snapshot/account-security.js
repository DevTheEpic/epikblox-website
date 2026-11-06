export async function setupAccountSecurity({document:doc=document,fetch:request=fetch}={}){
  const el=id=>doc.getElementById(id);let enabled=false,settingUp=false,busy=false;
  const show=(text,error=false)=>{el('security-message').textContent=text;el('security-message').classList.toggle('error',error);};
  const api=async(path,body)=>{
    const response=await request(path,{cache:'no-store',signal:AbortSignal.timeout(15000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Security settings could not load.');return data;
  };
  const controls=()=>{el('security-action').disabled=busy;el('security-action').textContent=enabled?'Disable two-factor authentication':settingUp?'Enable two-factor authentication':'Set up authenticator';el('security-code-field').hidden=!enabled&&!settingUp;el('security-setup').hidden=!settingUp;};
  const load=async()=>{
    const data=await api('/api/account/security');enabled=data.twoFactorEnabled;
    const factor=el("email-factor-field");if(factor)factor.hidden=!enabled;
    el('security-state').textContent=enabled?'Enabled · '+data.recoveryCodesRemaining+' recovery codes remaining.':'Disabled. Add an authenticator to protect your account.';
    const badges=el('account-badges');badges.replaceChildren();
    for(const badge of data.badges){const card=doc.createElement('div');card.className='account-badge';const image=doc.createElement('img');image.src=badge.image;image.alt=badge.name;image.width=75;image.height=75;const title=doc.createElement('strong');title.textContent=badge.name;const description=doc.createElement('p');description.textContent=badge.description;card.append(image,title,description);badges.append(card);}
    if(!data.badges.length)badges.textContent='Verify your email to earn your first badge.';
    el('badges-panel').hidden=false;controls();
  };
  el('security-form').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;busy=true;controls();show('Saving security settings...');
    try{
      const body={password:el('security-password').value,code:el('security-code').value.trim()},path=enabled?'disable':settingUp?'enable':'setup';
      const data=await api('/api/account/security/'+path,body);
      if(path==='setup'){settingUp=true;el('security-secret').value=data.secret;el('security-app').href=data.uri;show('Add the setup key to your authenticator, then enter its 6-digit code below.');}
      else{
        settingUp=false;el('security-secret').value='';el('security-app').removeAttribute('href');el('security-password').value='';el('security-code').value='';
        if(data.recoveryCodes){el('recovery-codes').value=data.recoveryCodes.join('\n');el('recovery-panel').hidden=false;show('Two-factor authentication enabled. Save your recovery codes. Other sessions were signed out.');}
        else{el('recovery-codes').value='';el('recovery-panel').hidden=true;show('Two-factor authentication disabled. Other sessions were signed out.');}
        await load();
      }
    }catch(error){show(error.message,true);}
    finally{busy=false;controls();}
  });
  el('hide-recovery').onclick=()=>{el('recovery-codes').value='';el('recovery-panel').hidden=true;};
  el('download-recovery').onclick=()=>{
    const url=URL.createObjectURL(new Blob(['EpikBlox recovery codes\nEach code works once. Keep these private.\n\n'+el('recovery-codes').value+'\n'],{type:'text/plain'})),link=doc.createElement('a');link.href=url;link.download='EpikBlox-recovery-codes.txt';doc.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  doc.addEventListener('epik-email-verified',()=>load().catch(error=>show(error.message,true)));
  busy=true;controls();try{await load();}catch(error){show(error.message,true);}finally{busy=false;controls();}
}
