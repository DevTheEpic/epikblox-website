const $=id=>document.getElementById(id),date=value=>new Date(value).toLocaleString();
let state,busy=false;
const make=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
const status=(text,error=false)=>{$('appeal-status').textContent=text;$('appeal-status').className=error?'error':'';};
async function api(body){
 const response=await fetch('/api/appeals',{method:body?'POST':'GET',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
 const type=response.headers.get('Content-Type')||'';if(!type.includes('application/json'))throw Error('The appeal service is temporarily unavailable. Please retry.');
 const data=await response.json();if(!response.ok)throw Error(data.error||'Could not load appeals.');return data;
}
function banInfo(){
 $('appeal-ban').textContent=$('appeal-kind').value==='account'?'Account ban reason: '+state.account.reason:'Your IP restriction will be reviewed. You do not need to enter your IP address.';
}
async function load(){
 state=await api();$('appeal-identity').textContent=state.signedIn?'Signed in as '+state.username:state.ip?'You can appeal this IP ban without an account. Keep this browser’s cookies to check your appeal later.':'Log in to appeal an account ban. IP appeals are available from a blocked network.';
 $('appeal-logout').hidden=!state.signedIn;
 $('appeal-kind').replaceChildren();
 for(const [kind,label] of [['account','Account ban'],['ip','IP ban']])if(state[kind])$('appeal-kind').add(new Option(label,kind));
 $('appeal-form').hidden=!$('appeal-kind').options.length;if(!$('appeal-form').hidden)banInfo();
 $('appeal-empty').textContent=state.appeals.length?'':'You have no appeals in this account or browser.';
 $('appeal-cases').replaceChildren(...state.appeals.map(row=>{
  const item=make('li',''),title=make('h3',(row.kind==='ip'?'IP ban':'Account ban')+' — '+(row.status==='open'?row.reviewer?'In review':'Waiting for review':row.status==='approved'?'Approved':'Denied'));
  item.append(title,make('p','Submitted '+date(row.createdAt)),make('p',row.message));
  if(row.status==='open'){item.append(make('p',row.reviewer?'Reviewer: '+row.reviewer:'Waiting for an available reviewer.'));if(row.overdue)item.append(make('strong','Over 48 hours old — flagged for owner attention.'));}
  if(row.decision)item.append(make('p','Decision: '+row.decision),make('p','Reviewed '+date(row.decidedAt)));
  if(row.status==='approved')item.append(make('p','The reviewed restriction was removed. Any separate bans still apply.'));
  return item;
 }));
}
$('appeal-kind').onchange=banInfo;
$('appeal-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;$('appeal-submit').disabled=true;status('Submitting appeal…');
 try{const data=await api({kind:$('appeal-kind').value,message:$('appeal-message').value.trim()});$('appeal-message').value='';await load();status(data.duplicate?'This ban already has an appeal. Its current status is shown below.':'Appeal submitted. You can check its status on this page.');}
 catch(error){status(error.message,true);}finally{busy=false;$('appeal-submit').disabled=false;}
};
try{await load();}catch(error){status(error.message,true);$('appeal-empty').textContent='Refresh this page to try again.';}
