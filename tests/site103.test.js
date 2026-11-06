import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {currentSiteRedirect,currentSiteURL,removeRetiredUIOption} from '../src/site-routing.js';
import {isSitePagePath,transformNewPageHTML,handleNewPageRequest} from '../src/new-page-routing.js';
import {presentationAssets,gamePresentationAssets} from '../src/site-presentation.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const request=(path,cookie='epik_ui=classic',method='GET')=>new Request('https://epik.test'+path,{method,headers:{Cookie:cookie}});

test('every stored website page and its aliases use current UI regardless of saved preference',()=>{
 const manifest=JSON.parse(read('release102-assets-manifest.json'));
 const paths=Object.keys(manifest).filter(p=>p.endsWith('/index.html')&&isSitePagePath(p));
 assert.ok(paths.length>30);
 for(const p of paths)for(const path of [p,p.slice(0,-10),p.slice(0,-11)||'/'])for(const cookie of ['','epik_ui=classic','epik_ui=new'])for(const method of ['GET','HEAD']){
  const r=currentSiteRedirect(request(path+'?q=hello%20world',cookie,method));assert.equal(r.status,303,path);assert.match(r.headers.get('Location'),/^\/new\//);assert.match(r.headers.get('Location'),/\?q=hello%20world$/);
  assert.equal(r.headers.has('Set-Cookie'),!!cookie);
 }
});
test('encoded old aliases retire safely, while games, APIs, downloads and logout keep their endpoints',()=>{
 assert.equal(currentSiteRedirect(request('/%61ccount/')).headers.get('Location'),'/new/account/');
 for(const p of ['/api/me','/api/account/bio','/play/test/','/game.js','/new/account','/logout','/logout/','/download/Epikblox.exe','//evil.test/','/%zz'])assert.equal(currentSiteURL(request(p)),null,p);
 assert.equal(currentSiteRedirect(request('/login','','POST')),null);
});
test('edge rules cover all physical website aliases including character/index.html',()=>{
 const rules=JSON.parse(read('wrangler.jsonc')).assets.run_worker_first;
 const matches=p=>rules===true||rules.some(rule=>new RegExp('^'+rule.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replaceAll('*','.*')+'$').test(p));
 for(const p of Object.keys(JSON.parse(read('release102-assets-manifest.json'))).filter(p=>p.endsWith('/index.html')&&isSitePagePath(p)))for(const alias of [p,p.slice(0,-10),p.slice(0,-11)||'/'])assert.ok(matches(alias),alias);
 assert.ok(matches('/%61ccount/index.html'));assert.ok(rules===true||!rules.includes('/*'));
});
test('settings keep theme and all functional sections without the layout switch or its script',()=>{
 for(const p of ['epikblox-blank/public/account/index.html','epikblox-blank/public/new/account/index.html']){
  const html=transformNewPageHTML(read(p)),doc=new JSDOM(html).window.document;
  assert.equal(doc.querySelector('[id^="ui-preference"]'),null);assert.doesNotMatch(html,/\/ui-preference\.js|classic-theme\.css/);
  assert.deepEqual([...doc.querySelector('#settings-theme').options].map(o=>o.value),['white','black']);
  for(const id of ['settings-profile','settings-appearance','settings-theme'])assert.ok(doc.getElementById(id),id);
 }
 const sample='<section id="ui-preference"><div>Layout</div><button id="ui-preference-toggle">Switch</button></section><section id="keep">Keep</section><script type="module" src="/ui-preference.js?v=1"></script>';
 assert.equal(removeRetiredUIOption(sample),'<section id="keep">Keep</section>');
 assert.match(presentationAssets,/new\/site-2016.css/);assert.doesNotMatch(presentationAssets,/classic-theme/);assert.match(gamePresentationAssets,/site-halloween.css/);
});
test('new-page form handling retains body, authorization denial, cookies and current presentation',async()=>{
 const r=new Request('https://epik.test/new/login',{method:'POST',headers:{Cookie:'epik_ui=classic','Content-Type':'application/x-www-form-urlencoded'},body:'username=fixture&password=test'});
 const response=await handleNewPageRequest(r,{ASSETS:{fetch:async()=>{throw Error('No public template on denied POST');}}},null,async original=>{
  assert.equal(new URL(original.url).pathname,'/login');assert.equal(original.method,'POST');assert.equal(await original.text(),'username=fixture&password=test');
  return new Response('<html><head></head><body><main>Invalid credentials</main></body></html>',{status:403,headers:{'Content-Type':'text/html','Set-Cookie':'session=fixture; HttpOnly'}});
 });
 assert.equal(response.status,403);assert.match(response.headers.get('Set-Cookie'),/session=fixture/);assert.match(response.headers.get('Set-Cookie'),/epik_ui=; Path=\/; Max-Age=0/);
 assert.match(await response.text(),/new\/site-2016.css/);
});
