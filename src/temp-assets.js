import {classicLogoPath} from './temp-paths.js';
export const classicCSS=String.raw`
html:root { color-scheme:light!important; background:#fff!important; }
html body[data-temp-classic] { margin:8px auto!important; padding:0 8px!important; width:780px!important; max-width:100%!important; box-sizing:border-box; background:#fff!important; color:#000!important; font:13px Arial,Helvetica,sans-serif!important; }
body[data-temp-classic] * { border-radius:0!important; box-shadow:none!important; text-shadow:none!important; font-family:Arial,Helvetica,sans-serif!important; }
body[data-temp-classic] a { color:#0000ee!important; text-decoration:underline!important; }
body[data-temp-classic] a:visited { color:#551a8b!important; }
body[data-temp-classic] button,body[data-temp-classic] input[type=submit],body[data-temp-classic] .btn,body[data-temp-classic] a.btn-primary,body[data-temp-classic] a.btn-medium,body[data-temp-classic] .download-button { appearance:auto!important; background:#eee!important; color:#000!important; border:2px outset #ddd!important; font:13px Arial!important; padding:2px 8px!important; min-height:0!important; height:auto!important; letter-spacing:normal!important; text-transform:none!important; cursor:pointer; }
body[data-temp-classic] a:is(.btn,.btn-primary,.btn-medium,.download-button) { color:#111!important; text-decoration:none!important; }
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
#temp-header .temp-brand { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px 12px; padding:8px 10px; background:#ddd; border-bottom:1px solid #777; }
body[data-temp-classic] img[data-temp-logo] { display:block; height:auto!important; max-width:min(100%,340px); aspect-ratio:5.6/1; object-fit:cover; object-position:50% 51%; }
#temp-header .temp-brand a { display:block; max-width:100%; }
#temp-header .temp-brand img { width:clamp(185px,48vw,275px); }
#temp-header .temp-brand small { font-size:11px; }
#temp-header nav { padding:5px 8px; text-align:center; background:#eee; }
#temp-header nav a { margin:0 5px; }
#temp-header .temp-account { padding:5px 8px; border-top:1px solid #aaa; font-size:12px; }
#temp-header form { display:inline; margin:0; }
body[data-temp-classic] [data-epik-theme-toggle],body[data-temp-classic] .site-theme-standalone { display:none!important; }
@media(max-width:600px){body[data-temp-classic] .download-platforms {grid-template-columns:1fr!important;} #temp-header .temp-brand small {float:none;display:block;} }
`;
export const classicHeader=`<header id="temp-header"><div class="temp-brand"><a href="/temp"><img data-temp-logo src="${classicLogoPath}" width="275" height="49" alt="Epikblox Beta"></a><small>Build. Play. Make friends.</small></div><nav aria-label="Main navigation"><a href="/temp">Home</a> | <a href="/temp/games">Games</a> | <a href="/temp/catalog">Catalog</a> | <a href="/temp/assets">Assets</a> | <a href="/temp/character">My Character</a> | <a href="/temp/members">People</a> | <a href="/temp/BrickNews">News</a> | <a href="/temp/downloads">Downloads</a></nav><div class="temp-account"><span data-temp-guest><a href="/temp/login">Login</a> | <a href="/temp/signup">Register</a></span><span data-temp-member hidden>Welcome, <a data-temp-name href="/temp/account"></a>! | <a href="/temp/account">My Account</a> | <a href="/temp/friends">Friends</a> | <form action="/temp/logout" method="post"><button type="submit">Logout</button></form></span><span data-temp-authorized></span></div></header>`;
