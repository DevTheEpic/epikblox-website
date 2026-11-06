export const BRICK_NEWS_BODY=`<div class="epik-brick-news">
 <h1>Brick News</h1>
 <article aria-labelledby="brick-news-update-title">
  <header><p class="news-date"><time datetime="2026-10-25">October 25, 2026</time></p><h2 id="brick-news-update-title">New moves and better shadows</h2></header>
  <p>Hey everyone!</p>
  <p>I’ve updated the R6 animations! Your character now runs whenever you move, and I’ve added smoother idle, jumping, falling, and climbing animations. I kept equipping, tool actions, and sitting the same.</p>
  <p>I also fixed the pitch-black shadows and added Global Shadows. You can turn them on or off in Game Settings.</p>
  <p>The Servers section will now stay on every game page, even when no servers are listed.</p>
  <p>We’re in beta now! Everyone gets the Beta Tester badge, and if you earned the Alpha Tester badge before, you’ll keep it.</p>
  <p>Thanks for playing and helping me make Epikblox better!</p>
 </article>
</div>`;
const STYLE=`<style data-epik-news-style>
html body .epik-brick-news{max-width:850px;margin:0 auto;color:var(--social-text,#222)}
html body .epik-brick-news>h1{margin:0 0 24px;padding:0;border:0;background:none;font-size:32px;line-height:1.2;color:inherit}
html body .epik-brick-news article{padding:28px 32px;border:1px solid var(--social-line,#d5d5d5);background:var(--social-panel,#fff);border-radius:3px}
html body .epik-brick-news header{position:static;background:none;padding:0;margin:0 0 24px;border:0;box-shadow:none}
html body .epik-brick-news h2{margin:8px 0 0;padding:0;border:0;background:none;font-size:26px;line-height:1.25;color:inherit}
html body .epik-brick-news p{font-size:16px;line-height:1.65;margin:0 0 18px;color:inherit}
html body .epik-brick-news p:last-child{margin-bottom:0}
html body .epik-brick-news .news-date{font-size:14px;color:var(--social-muted,#666);margin:0}
@media(max-width:600px){html body .epik-brick-news article{padding:22px 18px}html body .epik-brick-news>h1{font-size:28px}html body .epik-brick-news h2{font-size:23px}}
</style>`;

export function replaceBrickNews(html,path){
 if(!/^\/(?:new\/)?BrickNews(?:\/|\/index\.html)?$/.test(path))return html;
 return html.replace(/(<main\b[^>]*>)[\s\S]*?<\/main\s*>/i,(_,open)=>open+BRICK_NEWS_BODY+'</main>').replace('</head>',STYLE+'</head>');
}
