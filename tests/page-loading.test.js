import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
import {addSiteNavigation} from '../scripts/site-navigation.mjs';

test('public navigation is in the initial HTML, while account actions remain hidden until authentication',async()=>{
 const navigation=await readFile(new URL('../epikblox-blank/public/navbar.html',import.meta.url),'utf8');
 const home=await readFile(new URL('../epikblox-blank/public/home/index.html',import.meta.url),'utf8');
 const doc=new JSDOM(addSiteNavigation(home,navigation)).window.document;
 assert(doc.getElementById('site-header'));assert.equal(doc.getElementById('shared-header'),null);
 assert.equal(doc.querySelector('[data-member]').hidden,true);assert.equal(doc.getElementById('home-content').hidden,false);
 for(const href of ['/games','/catalog','/forums'])assert(doc.querySelector('.site-nav a[href="'+href+'"]'));
});

test('login code prompt is absent for ordinary login and accessible when the server requires a second factor',async()=>{
 const html=await readFile(new URL('../epikblox-blank/public/login/index.html',import.meta.url),'utf8');
 const source=await readFile(new URL('../epikblox-blank/public/pages/auth.js',import.meta.url),'utf8');
 for(const search of ['', '?error=invalid_login','?error=invalid_factor']){
  const window=new JSDOM(html).window;
  vm.runInNewContext(source,{document:window.document,location:{search},URLSearchParams});
  assert.equal(window.document.getElementById('login-factor').hidden,search!=='?error=invalid_factor');
  if(search==='?error=invalid_factor')assert.equal(window.document.getElementById('twoFactorCode').required,true);
 }
});

test('account email and authenticator forms retain their controls in compact disclosures',async()=>{
 const html=await readFile(new URL('../epikblox-blank/public/account/index.html',import.meta.url),'utf8'),doc=new JSDOM(html).window.document;
 for(const id of ['email-settings','security-settings']){
  const panel=doc.getElementById(id);assert.equal(panel.tagName,'DETAILS');assert.equal(panel.open,false);assert(panel.querySelector('summary'));assert(panel.querySelector('form'));
 }
 for(const id of ['email-verify-form','security-code-field','recovery-panel'])assert(doc.getElementById(id));
});

test('a server-rendered static avatar completes without starting the 3D renderer',async()=>{
 const url=new URL('../epikblox-blank/public/avatars.js',import.meta.url);
 let source=await readFile(url,'utf8');
 source=source.replace("'/avatar-materials.js?v=2'",JSON.stringify(new URL('../epikblox-blank/public/avatar-materials.js',import.meta.url).href));
 const {paintAvatar}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const attrs=new Map(),image={style:{},setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),set src(value){this.url=value;queueMicrotask(()=>this.onload?.());}};
 await paintAvatar(image,{},'Kaynem12','water',['hat'],'Smile');
 assert.equal(image.url,'/api/avatar-image?user=Kaynem12');assert.equal(attrs.get('aria-busy'),'false');assert.equal(image.onerror,null);
});
