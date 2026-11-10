import {classicLogoPath} from './temp-paths.js';
export const classicCSS=String.raw`
html body[data-temp-classic] { width:min(960px,100%); margin:0 auto!important; padding:12px!important; box-sizing:border-box; color:var(--new-text); background:var(--new-canvas); font:15px/1.45 'Source Sans Pro',Arial,sans-serif; }
body[data-temp-classic] [hidden] { display:none!important; }
body[data-temp-classic] #temp-header { border:1px solid #95a1ab; border-radius:3px; background:#f5f7f8; box-shadow:0 2px 4px #25334218; }
#temp-header .temp-brand { display:flex; align-items:center; min-height:64px; padding:6px 16px; background:var(--epik-metal); border-bottom:1px solid var(--epik-edge); }
#temp-header .temp-brand a { display:block; max-width:100%; }
#temp-header .temp-brand img { display:block; width:clamp(165px,48vw,255px); height:auto; aspect-ratio:5.7/1; object-fit:cover; object-position:50% 51%; }
#temp-header nav { display:flex; flex-wrap:wrap; gap:0; padding:0 6px; align-items:center; background:#e6eaed; border-bottom:1px solid #b7c0c7; }
#temp-header nav a { display:inline-flex; align-items:center; min-height:38px; padding:0 11px; color:#273846; font-weight:600; text-decoration:none; }
#temp-header nav a:hover,#temp-header nav a[aria-current=page] { background:#f9fbfc; box-shadow:inset 0 -2px #6a8192; }
#temp-header .temp-account { padding:6px 15px; color:#394a57; font-size:14px; }
#temp-header .temp-account a { color:#254e68; text-underline-offset:2px; }
#temp-header form { display:inline; margin:0; }
body[data-temp-classic] :is(.site-main,main:not(#builder),.legal-document,.site-footer,.container-main) { width:100%!important; min-width:0; max-width:100%; margin:14px 0!important; }
body[data-temp-classic] .download-platforms { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
body[data-temp-classic] .site-footer { position:static; padding:10px; text-align:center; }
body[data-temp-classic] .site-theme-standalone { display:none; }
@media(max-width:650px) {html body[data-temp-classic]{padding:6px!important;}#temp-header nav a{min-height:42px;padding:0 8px;}body[data-temp-classic] .download-platforms{grid-template-columns:1fr;} }
`;
export const classicHeader=`<header id="temp-header"><div class="temp-brand"><a href="/temp"><img data-temp-logo src="${classicLogoPath}" width="275" height="49" alt="Epikblox Beta"></a></div><nav aria-label="Main navigation"><a href="/temp">Home</a><a href="/temp/games">Games</a><a href="/temp/catalog">Catalog</a><a href="/temp/assets">Assets</a><a href="/temp/character">My Character</a><a href="/temp/members">People</a><a href="/temp/BrickNews">News</a><a href="/temp/downloads">Downloads</a></nav><div class="temp-account"><span data-temp-guest><a href="/temp/login">Login</a> | <a href="/temp/signup">Register</a></span><span data-temp-member hidden>Welcome, <a data-temp-name href="/temp/account"></a>! | <a href="/temp/account">My Account</a> | <a href="/temp/friends">Friends</a> | <form action="/temp/logout" method="post"><button type="submit">Logout</button></form></span><span data-temp-authorized></span></div></header>`;
