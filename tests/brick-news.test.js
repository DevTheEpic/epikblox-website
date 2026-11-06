import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {socialPresentation} from '../src/social-presentation.js';
for(const path of ['/BrickNews','/new/BrickNews/','/new/BrickNews/index.html'])test('Brick News replaces prior posts while preserving the current page shell: '+path,async()=>{
 const input='<html><head><title>Brick News</title></head><body class="current-theme"><header id="site-header">Current navigation</header><main class="site-main"><h1>Old posts</h1><p>I took a 2017 layout</p></main><footer>Current footer</footer></body></html>';
 const response=await socialPresentation(new Request('https://epik.test'+path),new Response(input,{headers:{'Content-Type':'text/html'}})),html=await response.text(),doc=new JSDOM(html).window.document;
 assert.equal(doc.querySelector('#site-header').textContent,'Current navigation');assert.equal(doc.querySelector('footer').textContent,'Current footer');assert.equal(doc.body.className,'current-theme');assert.equal(doc.querySelectorAll('article').length,1);
 assert.match(doc.querySelector('main').textContent,/I’ve updated the R6 animations/);assert.match(doc.querySelector('main').textContent,/runs whenever you move/);assert.ok(!/2017|Roblox|Old posts|behind the scenes/i.test(doc.querySelector('main').textContent));assert.match(html,/var\(--social-panel/);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});
