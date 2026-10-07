import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {renderAdminPage} from '../src/admin-page.js';
import {appealsPage} from '../src/appeals.js';
import {createAppealQueue} from '../epikblox-blank/public/admin-appeals.js';

test('admin UI pages through 60 cases and supports assignment, explanation and approval without rendering submitted HTML',async t=>{
 const dom=new JSDOM(renderAdminPage({username:'Bustus'}),{url:'https://epik.test/admin'}),previous={document:globalThis.document,confirm:globalThis.confirm};
 Object.assign(globalThis,{document:dom.window.document,confirm:()=>true});t.after(()=>{Object.assign(globalThis,previous);dom.window.close();});
 const $=id=>document.getElementById(id),rows=Array.from({length:60},(_,i)=>({id:String(i).padStart(64,'0'),kind:i%2?'ip':'account',username:'Player'+i,message:'<img src=x onerror=alert(1)>',status:'open',createdAt:new Date(Date.now()-3*86400000).toISOString(),overdue:true}));let busy=false,posted;
 const api=async(path,body)=>{
  if(body){posted=body;const row=rows.find(r=>r.id===body.id);if(body.action==='claim'){row.reviewerId=4;row.reviewer='Bustus';row.ownAssignment=true;}if(body.action==='approve'){row.status='approved';row.decision=body.note;row.decidedAt=new Date().toISOString();}return {ok:true};}
  const url=new URL(path,'https://epik.test/'),start=url.searchParams.has('after')?Number(url.searchParams.get('after'))+1:0;
  return {appeals:rows.slice(start,start+25),next:start+25<60?rows[start+24].id:null,openCount:60,overdueCount:60};
 };
 const load=createAppealQueue({me:{owner:true,permissions:['unban']},api,status:()=>{},setBusy:v=>busy=v,isBusy:()=>busy});
 await load();assert.equal($('appeals-list').children.length,25);assert.equal($('appeals-link').hidden,false);assert.equal($('appeals-list').querySelector('img'),null);
 await $('appeals-more').onclick();await $('appeals-more').onclick();assert.equal($('appeals-list').children.length,60);assert.equal($('appeals-more').hidden,true);
 await $('appeals-list').querySelector('button').onclick();assert.equal(posted.action,'claim');
 const first=$('appeals-list').firstElementChild;first.querySelector('textarea').value='Independent review confirms this ban was mistaken.';
 await first.querySelector('button').onclick();assert.equal(posted.action,'approve');assert.match(posted.note,/Independent review/);
 assert.equal(rows[0].status,'approved');assert.equal(busy,false);
});

test('guest appeal form submits an IP appeal and displays its private tracking status',async t=>{
 const dom=new JSDOM(await appealsPage().text(),{url:'https://epik.test/appeals'}),previous={document:globalThis.document,Option:globalThis.Option,fetch:globalThis.fetch};
 Object.assign(globalThis,{document:dom.window.document,Option:dom.window.Option});t.after(()=>{Object.assign(globalThis,previous);dom.window.close();});
 const state={signedIn:false,ip:{active:true},account:null,appeals:[]};let submitted;
 globalThis.fetch=async(_,options)=>{
  if(options.method==='POST'){submitted=JSON.parse(options.body);const appeal={id:'a'.repeat(64),kind:'ip',message:submitted.message,status:'open',createdAt:new Date().toISOString()};state.appeals=[appeal];return Response.json({appeal});}
  return Response.json(state);
 };
 const source=await readFile(new URL('../epikblox-blank/public/appeals.js',import.meta.url),'utf8');await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const $=id=>document.getElementById(id);assert.equal($('appeal-form').hidden,false);assert.equal($('appeal-kind').value,'ip');
 $('appeal-message').value='This shared network was mistakenly banned.';
 await $('appeal-form').onsubmit({preventDefault(){}});
 assert.equal(submitted.kind,'ip');assert.match($('appeal-cases').textContent,/Waiting for review/);assert.match($('appeal-status').textContent,/submitted/);
});
