import test from 'node:test';
import assert from 'node:assert/strict';
import {forumTextAllowed,filteredForumText} from '../src/forum-filter.js';
test('server filter catches case, repetition, spacing, punctuation, Unicode, leetspeak and encoded bypasses',()=>{
 for(const value of ['fuck','FuCk','f u c k','f.u.c.k','f___u___c___k','fuuuuuck','ＦＵＣＫ','fu\u200bck','fυck','fúck','sh1t','b!tch','&#102;uck','%66uck','\\u0066uck','fu🧱ck','f**k','f*ck','fuckyou','wtf','sex','ass','n1gg3r','k i l l y o u r s e l f','fuckfuckfuck','heyfuckifjdjdjfjfshit','dfhuscak','kcuf','tihs','hctib','xxkcufyy','f u u c k','s h i i t','llik flesruoy','k**f']){
  assert.equal(forumTextAllowed(value),false,value);
  const masked=filteredForumText(value);assert.match(masked,/#/,value);assert.equal(filteredForumText(masked),masked,'masking is stable: '+value);
 }
});
test('ordinary words, game names and multilingual messages remain usable',()=>{
 for(const value of ['classic castle','assassin','Scunthorpe','assessment','pass the class','DoomSpire and Towers','OH NOES! The moon is falling!','Hello friends!','Bonjour à tous','こんにちは','12345','grass blocks','I have a question about the game.','change my shirt','hold shift to run','my account','count the boxes','the game is lagging','push it','as soon as possible','Please document the issue','Hello 😊 friends!','####'])assert.equal(forumTextAllowed(value),true,value);
 assert.equal(filteredForumText('fuck'),'####');
});
test('masking preserves surrounding text and replaces the full disguised word',()=>{
 for(const [input,expected] of [
  ['Hello fuck friend','Hello #### friend'],
  ['fuckfuckfuck','############'],
  ['heyfuckifjdjdjfjfshit','#####################'],
  ['dfhuscak','########'],
  ['Nice %66uck build','Nice ###### build'],
  ['Hello &#102;uck friend','Hello ######### friend'],
  ['Nice f u c k build','Nice ####### build'],
  ['Hello kcuf friend','Hello #### friend'],
  ['half fuck kitchen','half #### kitchen'],
  ['fu shit ck','##########']
 ])assert.equal(filteredForumText(input),expected,input);
});
test('long repeated inputs and nested escapes stay bounded and produce stable output',()=>{
 const started=performance.now();
 for(const input of ['x'.repeat(4000),'fa'+'g'.repeat(3990)+'t','k'+'i '.repeat(1900)+'x','f'+'.'.repeat(3990)+'x','%2525252566uck']){
  const masked=filteredForumText(input);assert.equal(masked.length,input.length);assert.equal(filteredForumText(masked),masked);
 }
 assert(performance.now()-started<1500,'filter must not stall a server on repeated input');
});
test('UTF-8 percent encoding and inserted digits do not evade the shared filter',()=>{
 for(const input of [encodeURIComponent('ｆｕｃｋ'),encodeURIComponent('fúck'),'f2u6c2k']){
  assert.equal(forumTextAllowed(input),false,input);assert.match(filteredForumText(input),/^#+$/);
 }
});
test('spaces and underscores cannot make protected-word fragments bypass the filter',()=>{
 for(const word of ['fuck','shit','bitch','ass','asshole','nigger','nigga','faggot','retard','cock','cum','pussy']){
  for(let split=1;split<word.length;split++)for(const gap of [' ','_','__',' _ ']){
   const disguised=word.slice(0,split)+gap+word.slice(split),message='Hello '+disguised+' friend';
   assert.equal(filteredForumText(message),'Hello '+'#'.repeat(disguised.length)+' friend',message);
  }
  for(const gap of [' ','_'])assert.match(filteredForumText([...word].join(gap)),/^#+$/);
 }
});
test('innocent words and ordinary word boundaries are not treated as fuzzy reversed slurs',()=>{
 for(const text of ['again','Again!','against','I will try again','We began playing again','signal','design','assigned','nice place','as soon as possible','a song','can you assist me','this is a big game','hello everyone','the sky is bright','I forgot','spring','anything','something','sometimes','is this fine','this is it','can I do it','please help','happy birthday','fishing','finish','finished','water splashing','That sounds good','I like building','I am stuck','night','lights','right','cool avatar','flashlight','Can we fight again'])assert.equal(filteredForumText(text),text);
});
