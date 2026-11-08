import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {BSON} from 'mongodb';
import {openStudioSqlite} from './sqlite-store.mjs';

async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'epik-store-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return join(dir,'worlds.sqlite');
}
test('rejects other SQLite and ordinary files without changing their bytes',async t=>{
  const file=await temp(t);
  const other=new DatabaseSync(file);other.exec('CREATE TABLE personal(content TEXT)');other.close();
  const prior=await readFile(file);
  assert.throws(()=>openStudioSqlite(file));assert.deepEqual(await readFile(file),prior);
  await writeFile(file,'personal material');assert.throws(()=>openStudioSqlite(file));
  assert.equal(await readFile(file,'utf8'),'personal material');
});
test('real transaction isolation, rollback and conflicting draft revisions',async t=>{
  const file=await temp(t),store=openStudioSqlite(file),rows=store.db.collection('privateBuildGames');
  const read=new DatabaseSync(file,{readOnly:true});
  try{
    await rows.insertOne({_id:'draft',name:"'; DROP TABLE docs; --",revision:1});
    const s=store.db.client.startSession();
    await assert.rejects(s.withTransaction(async()=>{
      await rows.updateOne({_id:'draft',revision:1},{$inc:{revision:1}},{session:s});
      await store.db.collection('publishedGames').insertOne({_id:'never-published'},{session:s});
      // Separate connection must only see the last committed draft.
      assert.equal(BSON.deserialize(Buffer.from(read.prepare('SELECT data FROM docs WHERE collection=?').get('privateBuildGames').data)).revision,1);
      throw Error('interrupted publish');
    }),/interrupted publish/);
    assert.equal((await rows.findOne({_id:'draft'})).revision,1);
    assert.equal(await store.db.collection('publishedGames').countDocuments({}),0);
    const increment=()=>rows.updateOne({_id:'draft',revision:1},{$inc:{revision:1}});
    const attempts=await Promise.all([increment(),increment()]);
    assert.deepEqual(attempts.map(r=>r.matchedCount).sort(),[0,1]);
    await assert.rejects(rows.findOne({unknown:{$where:'javascript'}}),/Unsupported/);
    await assert.rejects(rows.updateOne({_id:'missing'},{$mul:{revision:2}}),/Unsupported/);
    assert.throws(()=>store.db.collection('unrelated-accounts'));
  }finally{read.close();await store.close();}
  const reopened=openStudioSqlite(file);
  try{const row=await reopened.db.collection('privateBuildGames').findOne({_id:'draft'});assert.equal(row.revision,2);assert.equal(row.name,"'; DROP TABLE docs; --");}
  finally{await reopened.close();}
});
test('unique/version data and Date values persist, duplicate updates roll back',async t=>{
  const file=await temp(t),store=openStudioSqlite(file);
  try{
    const rows=store.db.collection('publishedGames');
    await rows.createIndex({placeId:1},{name:'place',unique:true,partialFilterExpression:{placeId:{$type:'number'}}});
    await rows.insertOne({_id:'a',placeId:1});
    await rows.insertOne({_id:'b',placeId:2,at:new Date(1000)});
    await assert.rejects(rows.updateOne({_id:'b'},{$set:{placeId:1}}),{code:11000});
  }finally{await store.close();}
  const again=openStudioSqlite(file);
  try{
    const rows=again.db.collection('publishedGames');
    assert.equal((await rows.findOne({at:{$gt:new Date(999)}})).placeId,2);
    await assert.rejects(rows.insertOne({_id:'c',placeId:1}),{code:11000});
  }finally{await again.close();}
});
