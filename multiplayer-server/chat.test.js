import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleChat} from './chat.js';
import {handleSafeChat} from './safechat.js';
import {forumTextAllowed} from './forum-filter.js';
import {forumTextAllowed as forumFilter} from '../src/forum-filter.js';

const phrase=JSON.parse(readFileSync(new URL('./safechat.json',import.meta.url),'utf8'))[0].id;
const player=()=>({id:'player-1',name:'FixturePlayer',playerId:4});
test('typed chat uses the exact forum filter and trusted player identity',()=>{
 assert.equal(forumTextAllowed,forumFilter);
 const messages=[];
 assert.equal(handleChat(player(),{type:'chat',text:'  Hello   friends!\nこんにちは  ',id:'owner',name:'Bustus',nameColor:'#000000',admin:true},m=>messages.push(m)),true);
 assert.deepEqual(messages,[{type:'chat',id:'player-1',name:'FixturePlayer',nameColor:'#ffce7e',text:'Hello friends! こんにちは'}]);
});
test('profanity is replaced on the server and broadcast without rejecting the message',()=>{
 for(const text of ['f u c k','%66uck','ＦＵＣＫ','fu\u200bck','sh1t','k i l l y o u r s e l f','fuckfuckfuck','heyfuckifjdjdjfjfshit','dfhuscak','kcuf']){
  const messages=[],errors=[];
  assert.equal(handleChat(player(),{type:'chat',text,admin:true,filtered:true},m=>messages.push(m),m=>errors.push(m)),true,text);
  assert.equal(errors.length,0);assert.equal(messages.length,1);assert.match(messages[0].text,/#/);assert(forumTextAllowed(messages[0].text));
  assert.equal(messages[0].id,'player-1');assert.equal(messages[0].name,'FixturePlayer');
 }
});
test('invalid messages are returned only to the sender',()=>{
 for(const text of ['',123,'a'.repeat(161)]){
  const messages=[],errors=[];
  assert.equal(handleChat(player(),{type:'chat',text,admin:true,filtered:true},m=>messages.push(m),m=>errors.push(m)),false,String(text));
  assert.equal(messages.length,0);assert.equal(errors.length,1);assert.equal(errors[0].type,'chat-error');
 }
 assert.equal(handleChat(null,{type:'chat',text:'Hello'},()=>assert.fail()),false);
 assert.equal(handleChat(player(),{type:'other',text:'Hello'},()=>assert.fail()),false);
});
test('typed chat and safechat share a private spam limit, including masked messages',t=>{
 let now=1000;t.mock.method(Date,'now',()=>now);
 const user=player(),sent=[],errors=[];
 assert(handleChat(user,{type:'chat',text:'Hello'},m=>sent.push(m)));
 user.lastSafeChat=0;user.lastChat=0;
 assert.equal(handleSafeChat(user,{type:'safechat',phrase},m=>sent.push(m)),false);
 assert.equal(handleChat(user,{type:'chat',text:'Again'},m=>sent.push(m),m=>errors.push(m)),false);
 now+=1500;assert(handleSafeChat(user,{type:'safechat',phrase},m=>sent.push(m)));
 assert.equal(handleChat(user,{type:'chat',text:'Again'},m=>sent.push(m)),false);
 now+=1500;assert.equal(handleChat(user,{type:'chat',text:'fuck'},m=>sent.push(m)),true);assert.equal(sent.at(-1).text,'####');
 assert.equal(handleSafeChat(user,{type:'safechat',phrase},m=>sent.push(m)),false);
 now+=1500;assert(handleChat(user,{type:'chat',text:'Good game!'},m=>sent.push(m)));
 assert.equal(sent.length,4);assert.match(errors[0].message,/Wait/);
});
test('invalid safechat phrases cannot enter the chat stream',()=>{
 const user=player();assert.equal(handleSafeChat(user,{type:'safechat',phrase:'arbitrary message'},()=>assert.fail()),false);
 assert(handleChat(user,{type:'chat',text:'Ready'},()=>{}));
});
test('server broadcast preserves again and masks protected-fragment separator bypasses',()=>{
 for(const [text,expected]of [['again','again'],['Can we play again','Can we play again'],['as_s','####'],['as s','####'],['f_u_c_k','#######']]){
  const messages=[];assert(handleChat(player(),{type:'chat',text},m=>messages.push(m)));assert.equal(messages[0].text,expected);
 }
});
