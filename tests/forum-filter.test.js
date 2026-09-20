import test from 'node:test';
import assert from 'node:assert/strict';
import {forumTextAllowed,filteredForumText} from '../src/forum-filter.js';
test('server filter catches case, repetition, spacing, punctuation, Unicode, leetspeak and encoded bypasses',()=>{
 for(const value of ['fuck','FuCk','f u c k','f.u.c.k','f___u___c___k','fuuuuuck','ＦＵＣＫ','fu\u200bck','fυck','fúck','sh1t','b!tch','&#102;uck','%66uck','\\u0066uck','fu🧱ck','f**k','fuckyou','wtf','sex','ass','n1gg3r','k i l l y o u r s e l f'])assert.equal(forumTextAllowed(value),false,value);
});
test('ordinary words, game names and multilingual messages remain usable',()=>{
 for(const value of ['classic castle','assassin','Scunthorpe','assessment','pass the class','DoomSpire and Towers','OH NOES! The moon is falling!','Hello friends!','Bonjour à tous','こんにちは','12345','grass blocks','I have a question about the game.'])assert.equal(forumTextAllowed(value),true,value);
 assert.equal(filteredForumText('fuck'),'[Removed by the forum filter.]');
});
