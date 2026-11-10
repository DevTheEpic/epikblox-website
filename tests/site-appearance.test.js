import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {siteAppearanceHTML,siteWordmark} from '../src/site-appearance.js';
import {cleanRoutes130} from '../src/site-routes130.js';
import {transformTempHTML} from '../src/temp-pages.js';
import {installBobuxHeader} from '../epikblox-blank/public/new/header124.js';

const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('page appearance uses the supplied branding and keeps user images, forms and script contents',async()=>{
  const userImage='/api/assets/123/preview';
  const old='/assets/branding/epikblox-monochrome-2015-o.png';
  const fixture='<html><head><script src="/new/theme.js?v=2016-2"></script></head><body><header><img src="'+old+'"><button id="site-theme-toggle">White theme</button></header><img src="'+userImage+'"><form action="/login"></form><script>const example=\'<img src="'+old+'">\';</script></body></html>';
  const styled=siteAppearanceHTML(fixture);
  assert.equal(siteAppearanceHTML(styled),styled);
  const doc=new JSDOM(styled).window.document;
  assert.equal(doc.querySelector('header img').getAttribute('src'),siteWordmark);
  assert.equal(doc.querySelector('body > img').getAttribute('src'),userImage);
  assert.equal(doc.querySelector('form').getAttribute('action'),'/login');
  assert.ok(doc.querySelector('body script').textContent.includes(old));
  assert.ok(doc.querySelector('link[href="/site-appearance.css?v=nav-2"]'));
  assert.ok(doc.querySelector('[data-site-account-tools]'));
  assert.equal(doc.querySelector('#site-theme-toggle'),null);
  const dom=new JSDOM(styled,{url:'https://example.test',runScripts:'outside-only'});
  dom.window.localStorage.setItem('epik.new.theme','black');
  dom.window.eval(await read('../epikblox-blank/public/new/theme.js'));
  assert.equal(dom.window.document.documentElement.dataset.epikTheme,'silver');
  dom.window.epikDisplayShortcuts129.destroy();
  dom.window.close();
});

test('the balance menu mounts with the fixed site appearance',async()=>{
  const doc=new JSDOM('<div><span hidden data-site-account-tools></span></div>',{url:'https://example.test'}).window.document;
  installBobuxHeader(doc,doc.defaultView,()=>Promise.resolve({loggedIn:false}));
  assert.ok(doc.querySelector('[data-bobux-menu]'));
  doc.defaultView.close();
});

test('failed form submissions keep the returned status and cookies in the styled document',async()=>{
  const site=cleanRoutes130({fetch:async()=>new Response('<html><head></head><body>Try again</body></html>',{
    status:403,headers:{'Content-Type':'text/html; charset=utf-8','Set-Cookie':'attempt=1; HttpOnly'}
  })});
  const response=await site.fetch(new Request('https://example.test/login',{method:'POST',body:'identifier=test'}),{},{});
  assert.equal(response.status,403);
  assert.equal(response.headers.get('set-cookie'),'attempt=1; HttpOnly');
  assert.match(await response.text(),/site-appearance\.css/);
});

test('direct downloads and scoped pages retain their links and the same stylesheet',async()=>{
  for(const path of ['../epikblox-blank/public/download/index.html','../epikblox-blank/public/new/download/index.html']){
    const html=await read(path);
    const doc=new JSDOM(html).window.document;
    assert.equal(doc.querySelector('img.site-logo').getAttribute('src'),siteWordmark);
    assert.equal(doc.querySelector('link[href="/site-appearance.css?v=nav-2"]').rel,'stylesheet');
    assert.equal(doc.querySelector('[data-epik-installer]').getAttribute('href'),'/download/einstall.exe');
    assert.equal(html.includes("localStorage.getItem(storageKey)"),false);
    const scoped=new JSDOM(transformTempHTML(html,'https://example.test/download/')).window.document;
    assert.equal(scoped.querySelectorAll('#temp-header').length,1);
    assert.equal(scoped.querySelectorAll('link[href="/site-appearance.css?v=nav-2"]').length,1);
    assert.equal(scoped.querySelector('#temp-header img').getAttribute('src'),'/temp/_logo.png');
    assert.equal(scoped.querySelector('[data-epik-installer]').getAttribute('href'),'/download/einstall.exe');
  }
});
