import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {renderHelpGuide} from '../scripts/build-help.mjs';
import {cleanRoutes130} from '../src/site-routes130.js';
import {classicTempPages} from '../src/temp-pages.js';

const template = await readFile(new URL('../epikblox-blank/public/new/help/index.html', import.meta.url), 'utf8');
const paths = ['/help/studio', '/help/tutorials', '/help/troubleshooting'];
const site = classicTempPages(cleanRoutes130({fetch() { throw Error('Help must be public without account or database requests'); }}));
const env = {ASSETS: {fetch(request) {
  const path = new URL(request.url).pathname;
  const guide = paths.find(p => '/new'+p+'/' === path);
  if (!guide && path !== '/new/help/') return new Response(null,{status:404});
  const html = guide ? renderHelpGuide(template, guide.split('/').at(-1)) : template;
  return new Response(request.method === 'HEAD' ? null : html, {headers:{'Content-Type':'text/html; charset=utf-8'}});
}}};
const fetchPage = (path, options) => site.fetch(new Request('https://epik.test'+path, options), env, {});

test('all three guides and their complete topic lists are present in public HTML',async () => {
  for (const prefix of ['', '/temp']) {
    for (const path of ['/help', ...paths]) {
      const response = await fetchPage(prefix+path);
      assert.equal(response.status,200);
      const {window} = new JSDOM(await response.text());
      try {
        const main = window.document.querySelector('main');
        assert.deepEqual([...main.querySelectorAll('.help-guides a')].map(a=>a.getAttribute('href')),paths.map(p=>prefix+p));
        assert.equal(main.querySelectorAll('h1').length,1);
        if (path === '/help') continue;
        const topics = [...main.querySelectorAll('.help-contents a')];
        assert.ok(topics.length>=4);
        assert.equal(topics.length,main.querySelectorAll('section').length);
        const ids = [...main.querySelectorAll('[id]')].map(e=>e.id);
        assert.equal(new Set(ids).size,ids.length);
        for (const link of main.querySelectorAll('a[href^="#"]')) assert.ok(window.document.getElementById(link.hash.slice(1)),link.hash);
        if (path.endsWith('/tutorials')) for (const topic of topics) {
          const section=window.document.getElementById(topic.hash.slice(1));
          assert.ok(section.querySelectorAll('h3').length>=2);
          assert.ok(section.querySelector('pre code'));
        }
      } finally { window.close(); }
    }
  }
});

test('guide aliases keep queries and only GET and HEAD serve public guide documents',async () => {
  for (const path of paths) {
    for (const alias of [path+'/', '/new'+path+'/index.html']) {
      const redirect = await fetchPage(alias+'?from=studio');
      assert.equal(redirect.status,308);
      assert.equal(redirect.headers.get('Location'),path+'?from=studio');
    }
    for (const prefix of ['', '/temp']) {
      const head = await fetchPage(prefix+path,{method:'HEAD'});
      assert.equal(head.status,200);
      assert.equal(await head.text(),'');
      const denied = await fetchPage(prefix+path,{method:'POST'});
      assert.equal(denied.status,405);
      assert.equal(denied.headers.get('Allow'),'GET, HEAD');
    }
  }
});
