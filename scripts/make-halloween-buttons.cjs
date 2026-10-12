// Rasterize editable, code-native button artwork; labels stay real text in the site.
const fs=require('node:fs/promises'),path=require('node:path');
const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright':'playwright');
(async()=>{
 const out=path.resolve(__dirname,'../epikblox-blank/public/assets/halloween');await fs.mkdir(out,{recursive:true});
 const browser=await chromium.launch({headless:true,...(process.env.EPIK_CHROMIUM?{executablePath:process.env.EPIK_CHROMIUM}:{}),args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:256,height:64},deviceScaleFactor:1});
  const font=(await fs.readFile(path.resolve(__dirname,'../epikblox-blank/public/font.ttf'))).toString('base64');
  for(const [name,top,bottom,edge,label] of [['button-orange','#ffe0a0','#ed6d08','#45174f',''],['button-purple','#ab75cc','#592377','#260a39',''],['button-muted','#ddd4e3','#a598ae','#493752',''],['download','#ffe0a0','#ed6d08','#45174f','DOWNLOAD'],['unavailable','#ddd4e3','#a598ae','#493752','UNAVAILABLE']]){
   const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="64" viewBox="0 0 256 64"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="${top}"/><stop offset=".47" stop-color="${bottom}"/><stop offset=".5" stop-color="${bottom}"/><stop offset="1" stop-color="${top}"/></linearGradient></defs><path fill="${edge}" d="M0 0h256v64H0z"/><path fill="url(#fill)" d="M3 3h250v58H3z"/><path d="M5 59V5h246" fill="none" stroke="white" stroke-opacity=".65" stroke-width="2"/><path d="M251 5v54H5" fill="none" stroke="${edge}" stroke-opacity=".75" stroke-width="2"/><path d="M6 31h244" stroke="white" stroke-opacity=".18"/>${label?`<text x="128" y="41" text-anchor="middle" fill="#24102d" font-family="EpikFont" font-weight="bold" font-size="28">${label}</text>`:''}</svg>`;
   await fs.writeFile(path.join(out,name+'.svg'),svg);
   await page.setContent(`<style>@font-face{font-family:EpikFont;src:url(data:font/ttf;base64,${font})}html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);await page.evaluate(()=>document.fonts.ready);await page.locator('svg').screenshot({path:path.join(out,name+'.png'),omitBackground:true});
  }
  const circle='<svg xmlns="http://www.w3.org/2000/svg" width="224" height="224" viewBox="0 0 224 224"><defs><radialGradient id="orange" cx=".35" cy=".25" r=".85"><stop stop-color="#ffdd91"/><stop offset=".55" stop-color="#f18a14"/><stop offset="1" stop-color="#b84a00"/></radialGradient></defs><circle cx="112" cy="112" r="110" fill="#48205e"/><circle cx="112" cy="112" r="106" fill="#f9bb62"/><circle cx="112" cy="112" r="102" fill="url(#orange)" stroke="#77321b" stroke-width="2"/><path d="M26 77A94 94 0 0 1 189 58" fill="none" stroke="#ffeac0" stroke-opacity=".8" stroke-width="3"/></svg>';
  await fs.writeFile(path.join(out,'play.svg'),circle);await page.setViewportSize({width:224,height:224});await page.setContent('<style>html,body{margin:0;background:transparent}svg{display:block}</style>'+circle);await page.locator('svg').screenshot({path:path.join(out,'play.png'),omitBackground:true});
 }finally{await browser.close();}
})();
