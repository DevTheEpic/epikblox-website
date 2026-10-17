import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

async function fixture(){
 const dom=new JSDOM('<img id="portrait">',{url:'https://fixture.test'}),image=dom.window.document.querySelector('img');
 const source=(await readFile(new URL('../epikblox-blank/public/avatars.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replaceAll('export ','');
 const {paintAvatar,cancelAvatarPreview}=new Function('document','window','innerHeight','innerWidth','materialFor',source+';return {paintAvatar,cancelAvatarPreview};')(dom.window.document,dom.window,1000,1000,()=> 'normal');
 return {dom,image,paint:(username='Fixture')=>paintAvatar(image,{},username),cancel:()=>cancelAvatarPreview(image)};
}
test('a cold portrait can finish within the service deadline without becoming a placeholder',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const s=await fixture(),done=s.paint();
 t.mock.timers.tick(16000);
 assert.match(s.image.src,/\/api\/avatar-image\?user=Fixture$/);
 assert.equal(s.image.getAttribute('aria-busy'),'true');s.image.onload();await done;
 assert.equal(s.image.getAttribute('aria-busy'),'false');s.dom.window.close();
});
test('a visible portrait retry receives its own bounded deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const s=await fixture(),done=s.paint();
 t.mock.timers.tick(5000);s.image.onerror();t.mock.timers.tick(500);
 assert.match(s.image.src,/retry=1$/);t.mock.timers.tick(16000);
 assert.match(s.image.src,/retry=1$/);s.image.onload();await done;
 assert.equal(s.image.getAttribute('aria-busy'),'false');s.dom.window.close();
});
test('a permanently stalled portrait ends with a lightweight placeholder',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const s=await fixture(),done=s.paint();
 t.mock.timers.tick(22000);await done;
 assert.match(s.image.src,/^data:image\/svg\+xml/);assert.equal(s.image.getAttribute('aria-busy'),'false');s.dom.window.close();
});
test('removed cards cancel their image request and an old load cannot clear newer handlers',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const s=await fixture(),first=s.paint();
 t.mock.timers.tick(5000);const second=s.paint('Changed');await first;
 t.mock.timers.tick(18000);assert.match(s.image.src,/user=Changed$/);assert.equal(typeof s.image.onload,'function');
 s.cancel();await second;assert.equal(s.image.hasAttribute('src'),false);t.mock.timers.tick(30000);
 assert.equal(s.image.hasAttribute('src'),false);s.dom.window.close();
});
