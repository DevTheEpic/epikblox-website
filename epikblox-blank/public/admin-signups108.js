const $=id=>document.getElementById(id);
const panel=$('signup-controls108');
if(panel){
 const toggle=$('signup-toggle108'),refresh=$('signup-refresh108'),status=$('signup-state108'),feedback=$('signup-feedback108');
 let state=null,busy=false;
 async function request(body){
  const response=await fetch('/api/admin/signups',{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',
   signal:AbortSignal.timeout(15000),...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Could not check signup status.');return data;
 }
 function render(){
  toggle.disabled=busy||!state;refresh.disabled=busy;
  toggle.textContent=state?(state.enabled?'Disable signups':'Enable signups'):'Status unavailable';
  toggle.className=state?.enabled?'btn-red':'btn-green';
  status.textContent=state?(state.enabled?'Signups are enabled.':'Signups are disabled.'):'Signup status could not be verified.';
 }
 async function load(){
  if(busy)return;busy=true;render();feedback.textContent='Checking…';
  try{state=await request();feedback.textContent=state.updatedAt?'Last changed by '+state.updatedBy+' · '+new Date(state.updatedAt).toLocaleString():'';}
  catch(error){state=null;feedback.textContent=error.message;}
  finally{busy=false;render();}
 }
 toggle.addEventListener('click',async()=>{
  if(busy||!state)return;busy=true;render();feedback.textContent='Saving…';
  try{
   state=await request({enabled:!state.enabled,revision:state.revision});
   feedback.textContent=state.enabled?'New accounts can be created again.':'New account creation is blocked.';
  }catch(error){state=null;feedback.textContent=error.message+' Refresh status before trying again.';}
  finally{busy=false;render();}
 });
 refresh.addEventListener('click',load);
 $('refresh-dashboard')?.addEventListener('click',load);
 addEventListener('focus',load);
 load();
}
