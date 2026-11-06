import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {accountBadges,ensureBetaBadges} from '../src/account-badges.js';
import {handleInventory} from '../src/inventory.js';
import {memoryDB} from './helpers/memory-db.js';
import {startCommunityUI} from '../epikblox-blank/public/community-ui.js';
import {pageURL} from '../epikblox-blank/public/new/page-paths.js';

test('beta migration awards existing users once and preserves earned alpha badges',async()=>{
 const db=memoryDB({users:[{_id:'a',data:{isAlphaUser:true,bobux:37}},{_id:'b',data:{bobux:5}}]});
 await Promise.all([ensureBetaBadges(db),ensureBetaBadges(db)]);
 assert.deepEqual(accountBadges(db.rows.users[0]).map(b=>b.id),['alpha-tester','beta-tester']);
 assert.deepEqual(accountBadges(db.rows.users[1]).map(b=>b.id),['beta-tester']);assert.equal(db.rows.users[0].data.bobux,37);
 assert.equal(db.rows.accountMigrations.length,1);
 const beta=accountBadges({data:{isBetaUser:true}});assert.equal(beta.length,1);assert.equal(beta[0].name,'Beta Tester');
});
test('failed beta migration does not mark completion and can be retried',async()=>{
 const db=memoryDB({users:[{_id:'a',data:{isAlphaUser:true}}]});db.failWrite=(name)=>{if(name==='users')throw Error('offline');};
 await assert.rejects(ensureBetaBadges(db));assert.equal(db.rows.accountMigrations.length,0);
 db.failWrite=null;await ensureBetaBadges(db);assert.equal(db.rows.users[0].data.isBetaUser,true);
});
test('inventory is authenticated, hides removed and unowned assets, and pages real ownership',async()=>{
 const ids=Array.from({length:27},(_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
 const owner={_id:'a',playerId:4,username:'Tester',data:{ownedItems:['cone',...ids],equippedItems:[ids[0]]}};
 const db=memoryDB({users:[owner],creations:ids.map((id,i)=>({_id:id,name:'Item'+i,kind:i%2?'shirt':'package',removed:i===26,ownerName:'Creator',data:'DO NOT EXPOSE',ownerId:'PRIVATE'}))});
 const req=query=>new Request('https://epik.test/api/inventory'+query),run=(r,user=owner)=>handleInventory(r,{},async()=>user,(_env,fn)=>fn(db));
 assert.equal((await run(req(''),null)).status,401);assert.equal((await run(req('?playerId=nope'))).status,400);assert.equal((await run(req('?playerId=999'))).status,404);
 const first=await (await run(req('?playerId=4'))).json();assert.equal(first.total,27);assert.equal(first.items.length,24);assert(first.nextCursor);assert(first.items[0].equipped);
 assert(!JSON.stringify(first).includes('PRIVATE'));assert(!JSON.stringify(first).includes('DO NOT EXPOSE'));
 const second=await (await run(req('?playerId=4&after='+first.nextCursor))).json();assert.equal(second.items.length,3);assert.equal(second.nextCursor,null);assert(!second.items.some(i=>first.items.some(j=>i.id===j.id)));
 const shirts=await (await run(req('?category=shirt'))).json();assert.equal(shirts.total,13);assert(shirts.items.every(i=>i.kind==='shirt'));
 assert.equal(pageURL('/users/4/inventory'),'/new/users/4/inventory');assert.equal(pageURL('/inventory'),'/new/inventory');
});
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
test('friend menus require opening before Unfriend and preserve the existing action handler',async t=>{
 const dom=new JSDOM('<nav class="site-nav"><ul><li><a href="/new/character">Avatar</a></li></ul></nav><ul id="friends-list"><li data-person-card><a href="/new/users/5">Friend</a><div data-person-actions><button>Remove Friend</button></div></li></ul>',{url:'https://epik.test/new/friends'}),w=dom.window;
 let removed=0;const button=w.document.querySelector('button');button.onclick=()=>removed++;
 const ui=startCommunityUI(w,async()=>{throw Error('No request expected');});t.after(()=>{ui.dispose();w.close();});
 const menu=w.document.querySelector('.friend-options');assert.equal(menu.open,false);assert.equal(button.textContent,'Unfriend');assert(menu.contains(button));assert.equal(removed,0);
 menu.open=true;await settle();assert.equal(removed,0);assert.equal(menu.querySelector('a').pathname,'/new/users/5/inventory');button.click();assert.equal(removed,1);
 assert.equal(w.document.querySelectorAll('[data-inventory-nav]').length,1);ui.enhance();assert.equal(w.document.querySelectorAll('.friend-options').length,1);
 w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(menu.open,false);
});
test('profile unfriend returns Add Friend to the card after removal',async t=>{
 const dom=new JSDOM('<section class="profile-header-content"><div class="btn-friends"><button id="add-friend">Remove Friend</button></div></section>',{url:'https://epik.test/new/users/5'}),w=dom.window;
 const button=w.document.getElementById('add-friend');button.onclick=()=>button.textContent='Add Friend!';
 const ui=startCommunityUI(w,async()=>{});t.after(()=>{ui.dispose();w.close();});assert(button.closest('.friend-options'));
 button.click();await settle();assert(!button.closest('.friend-options'));assert(w.document.querySelector('.btn-friends').contains(button));assert.equal(w.document.querySelectorAll('.friend-options').length,1);
});
