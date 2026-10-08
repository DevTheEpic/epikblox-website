import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const source=readFileSync(new URL('../epikblox-blank/public/pages/profile.js',import.meta.url),'utf8').replace(/^import .*$/gm,'').replace(/load\(\);\s*$/,'return load();');
const run=new (Object.getPrototypeOf(async function(){}).constructor)('document','location','dateText','paintAvatar','$','element','api','time','getSession','renderProfileStats',source);
test('earned badges render on current and cached profile HTML without interrupting the avatar or profile',async()=>{
  for(const cached of [false,true]){
    const dom=new JSDOM(readFileSync(new URL('../epikblox-blank/public/users/index.html',import.meta.url),'utf8')),doc=dom.window.document;
    if(cached)doc.querySelector('.profile-badges-panel').remove();
    let avatars=0;const badges=[{id:'alpha-tester',name:'Alpha Tester',description:'Alpha test member',image:'/assets/badges/classic/veteran.png'}];
    const element=(tag,cls='',text='')=>{const node=doc.createElement(tag);node.className=cls;node.textContent=text;return node;};
    await run(doc,{pathname:'/users/72'},()=>'',()=>avatars++,id=>doc.getElementById(id),element,async()=>({player:{username:'AnotherPlayer',playerId:72,isAlphaUser:true,badges,bodyColors:{}},stats:{topics:0,replies:0},recentTopics:[],gameplayStats:{}}),()=>element('time'),async()=>({loggedIn:false}),()=>{});
    assert.equal(avatars,1);assert.equal(doc.getElementById('profile').hidden,false);assert.equal(doc.getElementById('profile-status').textContent,'');
    assert.equal(doc.querySelector('#profile-badges img').alt,'Alpha Tester');assert.equal(doc.querySelector('#profile-badges strong').textContent,'Alpha Tester');assert.equal(doc.getElementById('no-badges').hidden,true);
    dom.window.close();
  }
});
