export async function setupEmailSettings({document:doc=document,fetch:request=fetch,now=Date.now,setInterval:interval=setInterval,clearInterval:clear=clearInterval}={}){
  const el=id=>doc.getElementById(id),form=el('email-form'),verifyForm=el('email-verify-form'),send=el('email-send'),verify=el('email-verify'),message=el('email-message');
  let busy=true,retryAt=0,timer=null;
  const show=(text,error=false)=>{message.textContent=text;message.classList.toggle('error',error);};
  const buttons=()=>{
    const seconds=Math.max(0,Math.ceil((retryAt-now())/1000));
    send.disabled=busy||seconds>0;verify.disabled=busy;
    send.textContent=seconds?'Send again in '+seconds+'s':'Send verification code';
    if(!seconds&&timer!==null){clear(timer);timer=null;}
  };
  const wait=seconds=>{retryAt=now()+seconds*1000;if(timer===null)timer=interval(buttons,1000);buttons();};
  const paint=data=>{
    el('email-summary').textContent=data.verified?'Verified: '+data.email:'No verified email yet.';
    if(data.pendingEmail||data.email)el('email-address').value=data.pendingEmail||data.email;
    verifyForm.hidden=!data.pendingEmail;
    el('email-sent-to').textContent=data.pendingEmail?'Enter the code sent to '+data.pendingEmail+'. It expires after 15 minutes.':'';
  };
  const api=async(path,body)=>{
    const response=await request(path,{cache:'no-store',signal:AbortSignal.timeout(15000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    let data;try{data=await response.json();}catch{throw Error('Email settings could not load. Please try again.');}
    if(!response.ok){if(response.status===429)wait(Number(data.retryAfter)||60);throw Error(data.error||'Email settings could not load. Please try again.');}
    return data;
  };
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||retryAt>now())return;
    busy=true;buttons();show('Sending verification email...');
    try{
      const factor=el('email-factor')?.value;
      const data=await api('/api/account/email/send',{email:el('email-address').value,password:el('email-password').value,...(factor?{twoFactorCode:factor}:{})});
      el('email-password').value='';el('email-code').value='';if(el('email-factor'))el('email-factor').value='';
      if(data.verified){verifiedEmail=data.email;paint(data);show('This email is already verified.');}
      else{paint({...data,verified:!!verifiedEmail,email:verifiedEmail});wait(data.retryAfter||60);show('Verification email sent. Check your inbox and spam folder.');el('email-code').focus();}
    }catch(error){show(error.message,true);}
    finally{busy=false;buttons();}
  });
  let verifiedEmail=null;
  verifyForm.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;busy=true;buttons();show('Verifying email...');
    try{const data=await api('/api/account/email/verify',{code:el('email-code').value.trim()});verifiedEmail=data.email;paint(data);el('email-code').value='';show('Email verified. You can now log in with this email and your password.');doc.dispatchEvent(new doc.defaultView.Event('epik-email-verified'));}
    catch(error){show(error.message,true);}
    finally{busy=false;buttons();}
  });
  buttons();
  try{const data=await api('/api/account/email');verifiedEmail=data.verified?data.email:null;paint(data);if(!data.deliveryAvailable)show('Email verification is temporarily unavailable. Please try again later.',true);}
  catch(error){el('email-summary').textContent='Email settings unavailable.';show(error.message,true);}
  finally{busy=false;buttons();}
}
