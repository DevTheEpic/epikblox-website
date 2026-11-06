import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import {header124HTML} from '../../src/header124.js';
const root=process.cwd(),site='https://epikblox-website.justusguy421.workers.dev';
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});
let searches=0,fail=false;const layouts=[];
try{
 const context=await browser.newContext();
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());let name=u.pathname;if(u.origin!==site)return route.abort();
  if(name==='/api/search'){
   searches++;if(fail)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Search is temporarily unavailable. Please try again.'})});
   const q=u.searchParams.get('q'),playersPage=Number(u.searchParams.get('playersPage')||1),gamesPage=Number(u.searchParams.get('gamesPage')||1);
   const empty=q==='nothing';
   const players=empty?[]:(playersPage===1?[{playerId:3,username:'Fixture_Popular',friends:50},{playerId:2,username:'Fixture_Second',friends:20},{playerId:1,username:'Fixture_Last',friends:0}]:[{playerId:24,username:'Fixture_Next',friends:0}]).map(p=>({...p,url:'/new/users/'+p.playerId,headshot:'/new/images/epik-currency.svg'}));
   const games=empty?[]:[{name:'Fixture Popular Game',visits:250,url:'/new/games/crossroads'},{name:'Fixture Other Game',visits:30,url:'/new/games/fencing'}].map(g=>({...g,thumbnail:'/assets/places/crossroads.png'}));
   return route.fulfill({contentType:'application/json',body:JSON.stringify({q,players,games,playersTotal:empty?0:25,gamesTotal:games.length,playersPage,gamesPage,pageSize:24})});
  }
  if(name.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:JSON.stringify(name==='/api/me'?{loggedIn:false}:{items:[],friends:[],games:[]})});
  if(!path.extname(name))name=name.replace(/\/$/,'')+'/index.html';
  const specials={'/search115.css':'web115/search.css'};
  const options=specials[name]?[specials[name]]:['stage125/assets'+name,'stage124/assets'+name,'stage124/pages'+name,'stage123/assets'+name,'client/runtime-snapshot'+name];
  for(const f of options){try{
   let body=await fs.readFile(path.join(root,f));
   if(name.endsWith('.html')){
    let s=body.toString();if(!s.includes('src="/search115.js"'))s=s.replace('</head>','<link rel="stylesheet" href="/search115.css"><script type="module" src="/search115.js"></script></head>');
    s=header124HTML(s).replace(/src=["']\/search115\.js(?:\?[^"']*)?["']/g,'src="/new/search125.js"').replace('</head>','<link rel="stylesheet" href="/new/search125.css"></head>');body=Buffer.from(s);
   }
   return route.fulfill({body,contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.ttf':'font/ttf'})[path.extname(name)]||'application/octet-stream'});
  }catch{}}
  return route.fulfill({status:404,body:'Not found'});
 });
 for(const width of [1280,768,390,320])for(const theme of ['white','black']){
  const page=await context.newPage();await page.setViewportSize({width,height:900});await page.addInitScript(t=>localStorage.setItem('epik.new.theme',t),theme);
  await page.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
  const icon=await page.locator('.site-bobux124-toggle img').evaluate(e=>getComputedStyle(e).filter);assert.equal(icon,'brightness(0) invert(1)');
  if(width>=768){
   const before=searches,input=page.locator('#navbar-universal-search input');await input.fill('fixture');
   await page.waitForTimeout(350);assert.equal(searches,before);assert.equal(await page.locator('.epik-search-results').count(),0);
   await input.press('Enter');await page.waitForURL('**/new/search/?q=fixture');
  }else await page.goto(site+'/new/search/?q=fixture',{waitUntil:'networkidle'});
  await page.locator('#search-results125').waitFor({state:'visible'});
  assert.deepEqual(await page.locator('#search-players-list125 h3').allTextContents(),['Fixture_Popular','Fixture_Second','Fixture_Last']);
  assert.deepEqual(await page.locator('#search-games-list125 h3').allTextContents(),['Fixture Popular Game','Fixture Other Game']);
  assert.equal(await page.locator('#search-players-list125 img').count(),3);
  assert.equal(await page.locator('#search-page-form input').inputValue(),'fixture');
  assert.equal(await page.locator('.epik-search-results').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const sectionOrder=await page.evaluate(()=>document.querySelector('#search-players125').getBoundingClientRect().top<document.querySelector('#search-games125').getBoundingClientRect().top);assert(sectionOrder);
  if([1280,390].includes(width))await page.screenshot({path:`stage125/search-${width}-${theme}.png`,fullPage:true});
  if(width===1280&&theme==='white'){
   await page.locator('#search-players-pages125 a').filter({hasText:'Next'}).click();await page.waitForURL('**playersPage=2#search-players125');
   await page.locator('#search-players-list125 h3').filter({hasText:'Fixture_Next'}).waitFor();
   assert.match(await page.locator('#search-status125').innerText(),/friends, games by visits/);
   await page.locator('#search-page-form input').fill('nothing');await page.locator('#search-page-form button').click();await page.waitForURL('**q=nothing');await page.locator('#search-results125').waitFor({state:'visible'});
   assert.deepEqual(await page.locator('.search-empty125').allTextContents(),['No matching players.','No matching games.']);
   await page.locator('#search-page-form input').fill('<img src=x onerror=alert(1)>');await page.locator('#search-page-form button').click();await page.locator('#search-results125').waitFor({state:'visible'});
   assert.equal(await page.locator('#search-heading125 img').count(),0);assert.match(await page.locator('#search-heading125').innerText(),/<img/);
   fail=true;await page.goto(site+'/new/search/?q=fixture',{waitUntil:'networkidle'});await page.locator('#search-retry125').waitFor({state:'visible'});
   fail=false;await page.locator('#search-retry125').click();await page.locator('#search-results125').waitFor({state:'visible'});
  }
  layouts.push({width,theme,whiteIcon:true,noDropdown:true,noOverflow:true});await page.close();console.log('Passed',width,theme);
 }
 await fs.writeFile('qa/search125/browser-results.json',JSON.stringify({passed:true,fixtures:true,layouts,headerSubmit:true,noSearchWhileTyping:true,playersAboveGames:true,pagination:true,empty:true,retry:true,escapedQuery:true},null,2)+'\n');
}finally{await browser.close();}
