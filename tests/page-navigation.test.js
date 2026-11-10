import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {sidePages,primaryPages,pageHeader} from '../src/page-navigation.js';
import {siteAppearanceHTML} from '../src/site-appearance.js';
import {transformTempHTML} from '../src/temp-pages.js';
import {scopedPagePath} from '../src/temp-paths.js';
import {updatePageAccount} from '../epikblox-blank/public/new/nav-account.js';

const url='https://example.test/games';
const labels=[...primaryPages,...sidePages].map(([,name])=>name);
const template='<html><head></head><body><div id="shared-header"></div><main>Game list</main></body></html>';

test('every main navigation destination arrives in HTML before scripts or sign-in',async()=>{
  const canonical=siteAppearanceHTML(template,'/games');
  assert.equal(siteAppearanceHTML(canonical,'/games'),canonical);
  for(const [markup,selector] of [[canonical,'#site-header'],[transformTempHTML(canonical,url),'#temp-header']]){
    const dom=new JSDOM(markup,{url});
    const nav=dom.window.document.querySelector(selector);
    assert.deepEqual([...nav.querySelectorAll('nav a')].map(a=>a.textContent),labels);
    assert.equal(nav.querySelector('nav a[hidden], nav [inert], nav [data-browser-only]'),null);
    assert.equal(nav.querySelector('[data-page-admin]'),null);
    dom.window.close();
  }
  for(const file of ['../epikblox-blank/public/download/index.html','../epikblox-blank/public/new/download/index.html']){
    const data=await readFile(new URL(file,import.meta.url),'utf8');
    assert.ok(data.includes(pageHeader('/download')));
    assert.ok(data.includes('href="/download/einstall.exe"'));
  }
});

test('profile, creator access, admin and mobile updater links preserve session and native scopes',()=>{
  const original=siteAppearanceHTML(template,'/games');
  for(const [html,selector,map] of [[original,'#site-header',p=>p],[transformTempHTML(original,url),'#temp-header',scopedPagePath]]){
    const dom=new JSDOM(html,{url});
    const nav=dom.window.document.querySelector(selector);
    const select=q=>nav.querySelector(q)?.getAttribute('href');
    dom.window.document.documentElement.dataset.epikApp='android';
    updatePageAccount(nav,null,map);
    assert.equal(select('[data-page-updates]'),'/app/check-updates');
    assert.equal(select('[data-page-profile]'),map('/login'));
    const ordinary={loggedIn:true,username:'Member',playerId:36};
    updatePageAccount(nav,ordinary,map);
    assert.equal(select('[data-page-create]'),map('/assets/upload'));
    assert.equal(select('[data-page-profile]'),map('/users/36'));
    assert.ok(nav.querySelector('nav a[href*="download"]'));
    if(selector==='#site-header')assert.equal(nav.querySelector('[data-page-name]').textContent,'Member');
    updatePageAccount(nav,{...ordinary,canCreate:true,admin:true},map);
    assert.equal(select('[data-page-create]'),map('/create'));
    assert.equal(select('[data-page-admin]'),map('/admin'));
    updatePageAccount(nav,{loggedIn:false},map);
    assert.equal(select('[data-page-admin]'),undefined);
    assert.equal(select('[data-page-profile]'),map('/login'));
    assert.equal(nav.querySelectorAll('[data-page-updates]').length,1);
    dom.window.close();
  }
});
