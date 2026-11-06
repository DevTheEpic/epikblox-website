import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {startSocial} from '../epikblox-blank/public/social.js';
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
function fixture(t,extra=''){
 const dom=new JSDOM('<html data-epik-theme="white"><body><header id="existing-header">Header</header><ul id="new-friends"></ul>'+extra+'</body></html>',{url:'https://epik.test/new/',pretendToBeVisual:true});
 const w=dom.window;w.AbortSignal=globalThis.AbortSignal;
 const people=Array.from({length:12},(_,i)=>({player:{playerId:i+2,username:'Friend'+String(i+2).padStart(2,'0'),bodyColors:{},material:'normal',equippedItems:[],face:'Smile'},state:i===11?'playing':i===10?'online':'offline',gameURL:i===11?'/play/test/':null,unreadCount:i===11?2:0,unread:i===11,blocked:false,blockedByMe:false}));
 const messages=[{sequence:1,senderId:13,text:'hello',createdAt:new Date().toISOString()},{sequence:2,senderId:13,text:'come play',createdAt:new Date().toISOString()}],calls=[];let failSend=false;
 const fetcher=async(path,options)=>{
  const body=options.body?JSON.parse(options.body):null;calls.push({path,body});
  if(path==='/api/social')return Response.json(structuredClone({me:{playerId:1,username:'You'},friends:people,canChat:true}));
  if(path.startsWith('/api/chat?')){const u=new URL(path,'https://epik.test');return Response.json({messages:messages.filter(m=>m.sequence>Number(u.searchParams.get('after')||0)),hasMore:false});}
  if(path==='/api/chat/read'){const unreadCount=messages.filter(m=>m.senderId!==1&&m.sequence>body.sequence).length;people.at(-1).unreadCount=unreadCount;people.at(-1).unread=unreadCount>0;return Response.json({read:true,unreadCount});}
  if(path==='/api/chat/send'){if(failSend)return Response.json({error:'Connection interrupted.'},{status:503});const message={sequence:messages.length+1,senderId:1,text:body.text.replace(/shit/g,'####'),createdAt:new Date().toISOString()};messages.push(message);return Response.json({message});}
  throw Error('Unexpected request '+path);
 };
 const social=startSocial(w,fetcher);t.after(()=>{social.dispose();dom.window.close();});
 return {w,doc:w.document,social,messages,people,calls,set failSend(value){failSend=value;}};
}
test('home shows eight friends with in-game and online friends first, and menus preserve profile links',async t=>{
 const f=fixture(t);await settle();const cards=[...f.doc.querySelectorAll('.social-home-friend')];assert.equal(cards.length,8);assert.equal(cards[0].dataset.friendId,'13');assert.equal(cards[1].dataset.friendId,'12');
 cards[0].querySelector('button').click();let menu=f.doc.querySelector('[role="menu"]');assert.equal(menu.querySelector('a').getAttribute('href'),'/play/test/');assert.equal(menu.querySelectorAll('a')[1].getAttribute('href'),'/new/users/13');
 f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(f.doc.querySelector('[role="menu"]'),null);
 cards[2].querySelector('button').click();menu=f.doc.querySelector('[role="menu"]');assert(menu.querySelector('button').disabled);assert.equal(menu.textContent,'Join GameView ProfileChat');
});
test('the live Friends page cards sort and open avatar menus without activating Remove Friend',async t=>{
 const cards=[2,12,13].map(id=>'<li class="list-item avatar-card friends-container" data-person-card><div class="headshot-wrap"><a href="/new/users/'+id+'"><img alt="Friend"></a></div><button type="button">Remove Friend</button></li>').join('');
 const f=fixture(t,'<ul id="friends-list">'+cards+'</ul>');await settle();const rows=[...f.doc.querySelectorAll('#friends-list > li')];assert.deepEqual(rows.map(n=>n.querySelector('a').dataset.friendId),['13','12','2']);
 let removed=false;rows[0].querySelector('button').onclick=()=>{removed=true;};rows[0].querySelector('img').click();assert.equal(f.doc.querySelector('[role=menu]').textContent,'Join GameView ProfileChat');assert.equal(removed,false);
 const newCard=f.doc.createElement('li');newCard.dataset.personCard='';newCard.innerHTML='<div class="headshot-wrap"><a href="/new/users/3"><img></a></div>';f.doc.getElementById('friends-list').prepend(newCard);await settle();assert.equal(f.doc.querySelector('#friends-list > li a').dataset.friendId,'13');
});
test('red count badges are present and clear after a conversation is read',async t=>{
 const f=fixture(t);await settle();let badge=f.doc.querySelector('.social-tray-toggle .social-unread-badge');assert.equal(badge.textContent,'2');assert.equal(badge.hidden,false);
 f.social.openChat(13);await settle();badge=f.doc.querySelector('.social-tray-toggle .social-unread-badge');assert.equal(badge.hidden,true);assert.equal(f.social.windows.get(13).count.hidden,true);
});
test('sending is asynchronous and filtered without replacing the page, message log, input or draft focus',async t=>{
 const f=fixture(t);await settle();f.social.openChat(13);await settle();const chat=f.social.windows.get(13),header=f.doc.getElementById('existing-header'),log=chat.log,input=chat.input;
 input.value='hello shit';input.focus();const event=new f.w.Event('submit',{bubbles:true,cancelable:true});input.closest('form').dispatchEvent(event);assert(event.defaultPrevented);await settle();
 assert.equal(f.doc.getElementById('existing-header'),header);assert.equal(chat.log,log);assert.equal(chat.input,input);assert.equal(f.doc.activeElement,input);assert.equal(f.w.location.href,'https://epik.test/new/');assert.equal(input.value,'');assert.equal(log.children.length,3);assert.equal(log.lastElementChild.querySelector('p').textContent,'hello ####');
 input.value='draft stays here';f.messages.push({sequence:4,senderId:13,text:'new reply',createdAt:new Date().toISOString()});await f.social.refreshChat(13);assert.equal(input.value,'draft stays here');assert.equal(chat.log,log);assert.equal(log.children.length,4);
});
test('failed send keeps the draft and reuses its idempotency key on retry',async t=>{
 const f=fixture(t);await settle();f.social.openChat(13);await settle();const chat=f.social.windows.get(13);chat.input.value='keep this';f.failSend=true;
 chat.input.closest('form').dispatchEvent(new f.w.Event('submit',{cancelable:true}));await settle();assert.equal(chat.input.value,'keep this');assert.match(chat.status.textContent,/still here/);
 f.failSend=false;chat.input.closest('form').dispatchEvent(new f.w.Event('submit',{cancelable:true}));await settle();const sends=f.calls.filter(c=>c.path==='/api/chat/send');assert.equal(sends.length,2);assert.equal(sends[0].body.clientId,sends[1].body.clientId);assert.equal(chat.input.value,'');
});
test('a reply arriving before a send acknowledgement is fetched and inserted in order',async t=>{
 const f=fixture(t);await settle();f.social.openChat(13);await settle();const chat=f.social.windows.get(13);
 f.messages.push({sequence:3,senderId:13,text:'arrived between polls',createdAt:new Date().toISOString()});chat.input.value='my response';chat.input.closest('form').dispatchEvent(new f.w.Event('submit',{cancelable:true}));await settle();assert.equal(chat.cursor,2);
 await f.social.refreshChat(13);assert.deepEqual([...chat.log.children].map(n=>Number(n.dataset.sequence)),[1,2,3,4]);assert.equal(chat.cursor,4);
});
test('incoming messages preserve a scrolled-up position and the current draft',async t=>{
 const f=fixture(t);await settle();f.social.openChat(13);await settle();const chat=f.social.windows.get(13);Object.defineProperty(chat.log,'scrollHeight',{value:1000,configurable:true});Object.defineProperty(chat.log,'clientHeight',{value:200,configurable:true});chat.log.scrollTop=100;chat.input.value='unfinished';
 f.messages.push({sequence:3,senderId:13,text:'hello again',createdAt:new Date().toISOString()});await f.social.refreshChat(13);assert.equal(chat.log.scrollTop,100);assert.equal(chat.input.value,'unfinished');assert.equal(chat.seen,2);
});
