import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleCatalog} from '../src/catalog.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
const origin='https://epikblox.example';
const item=CATALOG_ITEMS[0];
const user={_id:'test-user',data:{ownedItems:[],equippedItems:[]}};
const request=(path,body={itemId:item.id},extra={})=>new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
const noDB=()=>{throw Error('Database must not be reached');};
const useDB=users=>async(env,fn)=>fn({collection:name=>{assert.equal(name,'users');return users;}});
test('public catalog lists the uploaded free visor without authentication',async()=>{
 const response=await handleCatalog(new Request(origin+'/api/catalog'),{},async()=>null,noDB);
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.loggedIn,false);assert.equal(result.items[0].price,0);assert.match(result.items[0].model,/2026-epikblox-visor\.glb$/);
});
test('purchases require sign-in and same-origin JSON',async()=>{
 assert.equal((await handleCatalog(request('/api/catalog/buy'),{},async()=>null,noDB)).status,401);
 assert.equal((await handleCatalog(request('/api/catalog/buy',{}, {Origin:'https://other.example'}),{},async()=>user,noDB)).status,403);
 assert.equal((await handleCatalog(request('/api/catalog/buy',{}, {'Content-Type':'text/plain'}),{},async()=>user,noDB)).status,415);
});
test('unknown items and oversized requests are rejected',async()=>{
 assert.equal((await handleCatalog(request('/api/catalog/buy',{itemId:'unlisted'}),{},async()=>user,noDB)).status,404);
 assert.equal((await handleCatalog(request('/api/catalog/buy',{itemId:'x'.repeat(2000)}),{},async()=>user,noDB)).status,413);
});
test('buy is account-scoped, grants once, and ignores client pricing',async()=>{
 let purchased=false,writes=0;
 const users={async updateOne(query,update){assert.equal(query._id,user._id);assert.deepEqual(query['data.ownedItems'],{$ne:item.id});assert.equal(update.$inc,undefined);assert.equal(update.$addToSet['data.ownedItems'],item.id);writes++;const matchedCount=purchased?0:1;purchased=true;return{matchedCount};},async findOne(query){assert.equal(query._id,user._id);return{data:{ownedItems:[item.id]}};}};
 for(let i=0;i<2;i++){const response=await handleCatalog(request('/api/catalog/buy',{itemId:item.id,price:-500}),{},async()=>user,useDB(users));assert.equal(response.status,200);assert.deepEqual((await response.json()).owned,[item.id]);}assert.equal(writes,2);
});
test('unowned items cannot be equipped',async()=>{
 const users={async updateOne(query){assert.equal(query._id,user._id);assert.equal(query['data.ownedItems'],item.id);return{matchedCount:0};}};
 assert.equal((await handleCatalog(request('/api/avatar/equip',{itemId:item.id,equipped:true}),{},async()=>user,useDB(users))).status,403);
});
test('equip and remove persist an atomic slot update and return saved equipment',async()=>{
 for(const equipped of [true,false]){
 const saved=equipped?[item.id]:[];
 const users={async updateOne(query,pipeline){assert.equal(query._id,user._id);assert.equal(query['data.ownedItems'],item.id);assert.ok(Array.isArray(pipeline));assert.deepEqual(pipeline[0].$set['data.equippedItems'].$concatArrays[1],saved);return{matchedCount:1};},async findOne(){return{data:{equippedItems:saved}};}};
 const response=await handleCatalog(request('/api/avatar/equip',{itemId:item.id,equipped}),{},async()=>user,useDB(users));assert.equal(response.status,200);assert.deepEqual((await response.json()).equipped,saved);
 }
});
test('invalid equip values are rejected before writing',async()=>{
 const users={updateOne(){throw Error('Must not write');}};
 assert.equal((await handleCatalog(request('/api/avatar/equip',{itemId:item.id,equipped:'true'}),{},async()=>user,useDB(users))).status,400);
});
