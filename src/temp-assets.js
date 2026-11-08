export const classicCSS=String.raw`
html:root { color-scheme:light!important; background:#fff!important; }
html body[data-temp-classic] { margin:8px auto!important; padding:0 8px!important; width:780px!important; max-width:100%!important; box-sizing:border-box; background:#fff!important; color:#000!important; font:13px Arial,Helvetica,sans-serif!important; }
body[data-temp-classic] * { border-radius:0!important; box-shadow:none!important; text-shadow:none!important; font-family:Arial,Helvetica,sans-serif!important; }
body[data-temp-classic] a { color:#0000ee!important; text-decoration:underline!important; }
body[data-temp-classic] a:visited { color:#551a8b!important; }
body[data-temp-classic] button,body[data-temp-classic] input[type=submit],body[data-temp-classic] .btn,body[data-temp-classic] .download-button { appearance:auto!important; background:#eee!important; color:#000!important; border:2px outset #ddd!important; font:13px Arial!important; padding:2px 8px!important; min-height:0!important; height:auto!important; letter-spacing:normal!important; text-transform:none!important; cursor:pointer; }
body[data-temp-classic] button:disabled { color:#777!important; cursor:default; }
body[data-temp-classic] input,body[data-temp-classic] select,body[data-temp-classic] textarea { appearance:auto!important; background:#fff!important; color:#000!important; border:2px inset #ddd!important; padding:2px!important; font:13px Arial!important; }
body[data-temp-classic] [hidden] { display:none!important; }
body[data-temp-classic] h1 { font-size:20px!important; margin:12px 0!important; color:#000!important; }
body[data-temp-classic] h2 { font-size:16px!important; margin:8px 0!important; color:#000!important; }
body[data-temp-classic] h3 { font-size:14px!important; color:#000!important; }
body[data-temp-classic] main,body[data-temp-classic] .site-main,body[data-temp-classic] #Body { margin:10px 0!important; padding:0!important; width:auto!important; min-width:0!important; max-width:100%!important; background:#fff!important; color:#000!important; }
body[data-temp-classic] section,body[data-temp-classic] .panel,body[data-temp-classic] .card,body[data-temp-classic] .download-platform,body[data-temp-classic] .section-content { background:#fff!important; color:#000!important; }
body[data-temp-classic] .panel,body[data-temp-classic] .download-platform { border:1px solid #999!important; padding:8px!important; }
body[data-temp-classic] .panel-title { background:#ddd!important; color:#000!important; padding:4px!important; }
body[data-temp-classic] .download-platforms { display:grid!important; grid-template-columns:repeat(2,minmax(0,1fr))!important; gap:8px!important; }
body[data-temp-classic] .download-platform { text-align:left!important; }
body[data-temp-classic] .platform-logo { width:32px!important; height:32px!important; float:left; margin-right:8px; }
body[data-temp-classic] .site-footer { position:static!important; background:#fff!important; color:#444!important; border-top:1px solid #999!important; margin:18px 0 0!important; padding:8px 0!important; font-size:11px!important; text-align:center; }
body[data-temp-classic] .site-footer a { margin:0 5px; }
body[data-temp-classic] #temp-header { border:1px solid #777; background:#ddd; color:#000; }
#temp-header .temp-brand { padding:12px 8px; background:#ddd; border-bottom:1px solid #777; }
#temp-header .temp-brand a { font:bold italic 32px Arial!important; color:#c00!important; text-decoration:none!important; letter-spacing:-2px; }
#temp-header .temp-brand small { float:right; font-size:11px; padding-top:10px; }
#temp-header nav { padding:5px 8px; text-align:center; background:#eee; }
#temp-header nav a { margin:0 5px; }
#temp-header .temp-account { padding:5px 8px; border-top:1px solid #aaa; font-size:12px; }
#temp-header form { display:inline; margin:0; }
body[data-temp-classic] [data-epik-theme-toggle],body[data-temp-classic] .site-theme-standalone { display:none!important; }
@media(max-width:600px){body[data-temp-classic] .download-platforms {grid-template-columns:1fr!important;} #temp-header .temp-brand small {float:none;display:block;} }
`;
export const classicHeader=`<header id="temp-header"><div class="temp-brand"><a href="/temp">EpikBlox</a><small>Build. Play. Make friends.</small></div><nav aria-label="Main navigation"><a href="/temp">Home</a> | <a href="/temp/games">Games</a> | <a href="/temp/catalog">Catalog</a> | <a href="/temp/character">My Character</a> | <a href="/temp/members">People</a> | <a href="/temp/BrickNews">News</a> | <a href="/temp/downloads">Downloads</a></nav><div class="temp-account"><span data-temp-guest><a href="/temp/login">Login</a> | <a href="/temp/signup">Register</a></span><span data-temp-member hidden>Welcome, <a data-temp-name href="/temp/account"></a>! | <a href="/temp/account">My Account</a> | <a href="/temp/friends">Friends</a> | <form action="/temp/logout" method="post"><button type="submit">Logout</button></form></span><span data-temp-authorized></span></div></header>`;
export const classicNavigation=String.raw`
(function(){
 const pageNames=new Set('home account catalog character characters login signup logout inventory forgot friends members about terms privacy BrickNews download downloads parents create build admin banned appeals 403 404 secret-button bobux search checkout games users'.split(' '));
 function map(value){
  if(typeof value!=='string'||!value||/^[#?]/.test(value)||/[\\\u0000-\u0020]/.test(value))return value;
  try{const u=new URL(value,location.href);if(u.origin!==location.origin)return value;
   let p=u.pathname.replace(/^\/(?:temp|new)(?=\/|$)/,'').replace(/\/index\.html$/,'').replace(/\/$/,'');
   if(!p)p='/home';
   if(/^\/(forums(?:\.html)?|epikclub|epicclubtesting\.html|bonus)$/.test(p))p='/bobux';
   if(!(/^\/[^/]+$/.test(p)&&pageNames.has(p.slice(1)))&&!/^\/(?:users\/[1-9][0-9]{0,14}(?:\/inventory)?|parents\/(?:guide|safety|community|faqs|membership|learning)|games\/(?:crossroads|doomspire|fencing|midnight-sword-fight|moon-falling|speeding-wall|teapots-of-doom|terrian-test|[1-9][0-9]{0,14}(?:\/[a-z0-9-]+)?|community\/[a-f0-9-]{36}))$/.test(p))return value;
   return (p==='/home'?'/temp':/^\/downloads?$/.test(p)?'/temp/downloads':'/temp'+p)+u.search+u.hash;
  }catch{return value;}
 }
 globalThis.__epikTempURL=map;
 globalThis.__epikTempPathname=value=>{let p=value.replace(/^\/temp(?=\/|$)/,'').replace(/^\/new(?=\/|$)/,'').replace(/\/index\.html$/,'').replace(/\/$/,'');if(!p)p='/home';if(p==='/downloads')p='/download';if(/^\/(forums(?:\.html)?|epikclub|epicclubtesting\.html|bonus)$/.test(p))p='/bobux';return p;};
 function update(el){const attr=el.matches('[formaction]')?'formaction':el.matches('form')?'action':'href';const old=el.getAttribute(attr),next=map(old);if(next!==old)el.setAttribute(attr,next);}
 function scan(node){if(node.nodeType!==1&&node.nodeType!==9)return;if(node.matches?.('a[href],form[action],[formaction]'))update(node);node.querySelectorAll('a[href],form[action],[formaction]').forEach(update);}
 const observer=new MutationObserver(records=>{for(const r of records){if(r.type==='attributes')update(r.target);else for(const n of r.addedNodes)scan(n);}});
 const observe=()=>observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['href','action','formaction']});observe();
 document.addEventListener('click',e=>{const a=e.target.closest?.('a[href],[formaction]');if(a)update(a);},true);
 document.addEventListener('submit',e=>{if(e.target.matches?.('form[action]'))update(e.target);if(e.submitter?.hasAttribute('formaction'))update(e.submitter);},true);
 window.addEventListener('pagehide',()=>observer.disconnect());window.addEventListener('pageshow',()=>{scan(document);observe();});
 document.addEventListener('DOMContentLoaded',async()=>{
  scan(document);
  const member=document.querySelector('[data-temp-member]');if(!member)return;
  try{const r=await fetch('/api/me',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)return;const u=await r.json();if(!u.loggedIn)return;
   document.querySelector('[data-temp-guest]').hidden=true;member.hidden=false;
   const name=document.querySelector('[data-temp-name]');name.textContent=u.username;name.href=Number.isSafeInteger(u.playerId)?'/temp/users/'+u.playerId:'/temp/account';
   const extra=document.querySelector('[data-temp-authorized]');for(const [ok,path,title] of [[true,'build','Build'],[u.canCreate,'create','Create'],[u.admin,'admin','Admin']])if(ok){const a=document.createElement('a');a.href='/temp/'+path;a.textContent=title;extra.append(' | ',a);}
  }catch{}
 });
})();
`;
