// Local Studio document storage only. BSON preserves dates/ObjectIds used by
// the shared site/game handlers. All values are bound to SQLite statements.
import {DatabaseSync} from 'node:sqlite';
import {AsyncLocalStorage} from 'node:async_hooks';
import {openSync,closeSync,lstatSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {BSON,ObjectId} from 'mongodb';

const APP_ID=0x45504258;
const collections=new Set(['localStudio','users','counters','privateBuildGames','publishedGames','publishedPlaceVersions','studioPlayTests','buildInvitations','creations','gamePlayers','gameStats','playerStats','statsEvents','networkBans']);
const fail=what=>{throw Error('Unsupported local Studio database operation: '+what);};
const duplicate=()=>Object.assign(Error('A local Studio unique key already exists.'),{code:11000});
const encode=value=>BSON.serialize(value,{checkKeys:false,ignoreUndefined:true});
const decode=bytes=>BSON.deserialize(Buffer.from(bytes));
const key=value=>encode({v:value}).toString('hex');
const scalar=value=>value instanceof ObjectId?value.toHexString():value instanceof Date?value.getTime():value;
function fields(path){
  const names=path.split('.');
  if(names.some(n=>!/^[-\w]+$/.test(n)||['__proto__','constructor','prototype'].includes(n))) fail('field path');
  return names;
}
function get(row,path){return fields(path).reduce((v,k)=>v!=null && Object.hasOwn(v,k)?v[k]:undefined,row);}
function set(row,path,value,remove=false){
  const names=fields(path);let target=row;
  for(const k of names.slice(0,-1)){
    if(remove&&target[k]==null)return;
    target=target[k]??={};
    if(typeof target!=='object'||Array.isArray(target))fail('nested update');
  }
  if(remove)delete target[names.at(-1)];else target[names.at(-1)]=value;
}
function eq(a,b){
  if(a==null || b==null)return a==null && b==null;
  if(a instanceof ObjectId || b instanceof ObjectId)return a instanceof ObjectId && b instanceof ObjectId && a.equals(b);
  if(a instanceof Date || b instanceof Date)return a instanceof Date && b instanceof Date && +a===+b;
  if(Array.isArray(a)&&!Array.isArray(b)) return a.some(x=>eq(x,b));
  return typeof a==='object'||typeof b==='object'?key(a)===key(b):a===b;
}
function condition(got,want){
  if(want instanceof RegExp)return typeof got==='string'&&want.test(got);
  if(!want || typeof want!=='object' || want instanceof Date || want instanceof ObjectId || Array.isArray(want))return eq(got,want);
  if(!Object.keys(want).some(k=>k.startsWith('$')))return eq(got,want);
  return Object.entries(want).every(([op,v])=>{
    switch(op){
      case '$exists':return (got!==undefined)===v;
      case '$type':if(v!=='number')return fail('$type '+v);return typeof got==='number';
      case '$ne':return !eq(got,v);
      case '$in':return v.some(item=>eq(got,item));
      case '$not':return !condition(got,v);
      case '$regex':return typeof got==='string'&&new RegExp(v).test(got);
      case '$gt':case '$gte':case '$lt':case '$lte':{
        if(got==null|| typeof scalar(got)!==typeof scalar(v) || (got instanceof Date)!==(v instanceof Date))return false;
        const a=scalar(got),b=scalar(v);
        return op==='$gt'?a>b:op==='$gte'?a>=b:op==='$lt'?a<b:a<=b;
      }
      default:return fail(op);
    }
  });
}
function validateFilter(filter){
  for(const [name,want] of Object.entries(filter)){
    if(name==='$and'||name==='$or'){
      if(!Array.isArray(want))fail(name);
      want.forEach(validateFilter);continue;
    }
    fields(name);
    if(want && typeof want==='object')for(const operator of Object.keys(want)){
      if(operator.startsWith('$')&&!['$exists','$type','$ne','$in','$not','$regex','$gt','$gte','$lt','$lte'].includes(operator))fail(operator);
    }
  }
}
function matches(row,filter){
  return Object.entries(filter).every(([path,value])=>{
    if(path==='$and')return value.every(q=>matches(row,q));
    if(path==='$or')return value.some(q=>matches(row,q));
    return condition(get(row,path),value);
  });
}
function project(row,spec){
  if(!spec)return row;
  if(!Object.entries(spec).some(([k,v])=>k!=='_id'&&v) && spec._id!==1){
    for(const [k,v] of Object.entries(spec))if(!v)set(row,k,undefined,true);
    return row;
  }
  const result=spec._id===0?{}:{_id:row._id};
  for(const [k,v] of Object.entries(spec))if(v && get(row,k)!==undefined)set(result,k,get(row,k));
  return result;
}
function apply(row,update,newRow){
  for(const [op,values] of Object.entries(update))for(const [field,value] of Object.entries(values)){
    if(field==='_id')fail('mutating _id');
    const old=get(row,field);
    switch(op){
      case '$set':set(row,field,value);break;
      case '$unset':set(row,field,undefined,true);break;
      case '$setOnInsert':if(newRow)set(row,field,value);break;
      case '$inc':
        if(typeof value!=='number'||(old!==undefined&&typeof old!=='number'))fail('$inc type');
        set(row,field,(old??0)+value);break;
      case '$addToSet':case '$pull':{
        if(old!==undefined&&!Array.isArray(old))fail('array update type');
        const arr=old??[];
        if(op==='$pull')set(row,field,arr.filter(x=>!eq(x,value)));
        else if(!arr.some(x=>eq(x,value)))set(row,field,[...arr,value]);
        break;
      }
      default:fail(op);
    }
  }
}

export function openStudioSqlite(filename){
  if(!isAbsolute(filename))throw Error('--sqlite requires an absolute path to a dedicated Studio file.');
  let fresh=false,sql;
  try{
    const fd=openSync(filename,'wx',0o600);closeSync(fd);fresh=true;
  }catch(e){if(e.code!=='EEXIST')throw e;}
  if(!lstatSync(filename).isFile())throw Error('The Studio SQLite path must be a regular file.');
  try{
    // Fail closed on an unrelated file. No PRAGMA or statement may write to it.
    if(!fresh){
      const inspect=new DatabaseSync(filename,{readOnly:true});
      try{
        if(inspect.prepare('PRAGMA application_id').get().application_id!==APP_ID ||
          inspect.prepare('PRAGMA user_version').get().user_version!==1 ||
          inspect.prepare('SELECT format FROM epik_meta').get()?.format!=='local-studio-1')
          throw Error('Unrecognized local Studio SQLite database.');
      }finally{inspect.close();}
    }
    sql=new DatabaseSync(filename);sql.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
    if(fresh){
      sql.exec('BEGIN IMMEDIATE');
      try{
        sql.exec(`PRAGMA application_id=${APP_ID}; PRAGMA user_version=1;
          CREATE TABLE epik_meta(format TEXT NOT NULL);
          CREATE TABLE docs(collection TEXT NOT NULL,id TEXT NOT NULL,data BLOB NOT NULL,PRIMARY KEY(collection,id)) WITHOUT ROWID;
          CREATE TABLE declarations(collection TEXT NOT NULL,name TEXT NOT NULL,spec TEXT NOT NULL,opts TEXT NOT NULL,PRIMARY KEY(collection,name)) WITHOUT ROWID;
          CREATE TABLE unique_values(collection TEXT NOT NULL,name TEXT NOT NULL,value TEXT NOT NULL,doc TEXT NOT NULL,
            PRIMARY KEY(collection,name,value),FOREIGN KEY(collection,doc) REFERENCES docs(collection,id) ON DELETE CASCADE) WITHOUT ROWID;
          CREATE INDEX unique_doc ON unique_values(collection,doc)`);
        sql.prepare('INSERT INTO epik_meta VALUES(?)').run('local-studio-1');sql.exec('COMMIT');
      }catch(e){sql.exec('ROLLBACK');throw e;}
    }
    sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
  }catch(error){sql?.close();throw error;}

  const connection=sql;const scope=new AsyncLocalStorage();
  let tail=Promise.resolve(),closed=false;
  function run(task){
    if(closed)return Promise.reject(Error('Local Studio storage is closed.'));
    if(scope.getStore()?.live)return task();
    const result=tail.then(async()=>{
      const turn={live:true,transaction:false};
      try{return await scope.run(turn,task);}finally{turn.live=false;}
    });
    tail=result.catch(()=>{});return result;
  }
  function tx(task){
    return run(async()=>{
      const turn=scope.getStore();
      if(turn.transaction)return task();
      connection.exec('BEGIN IMMEDIATE');turn.transaction=true;
      try{const value=await task();connection.exec('COMMIT');return value;}
      catch(error){connection.exec('ROLLBACK');throw error;}
      finally{turn.transaction=false;}
    });
  }
  const statement=text=>connection.prepare(text);
  const indexes=c=>statement('SELECT name,spec,opts FROM declarations WHERE collection=?').all(c).map(r=>({name:r.name,spec:JSON.parse(r.spec),opts:JSON.parse(r.opts)}));
  function rows(c,filter){
    if(Object.hasOwn(filter,'_id')&&(typeof filter._id!=='object'||filter._id instanceof ObjectId)){
      const hit=statement('SELECT data FROM docs WHERE collection=? AND id=?').get(c,key(filter._id));
      return hit?[hit]:[];
    }
    return statement('SELECT data FROM docs WHERE collection=?').iterate(c);
  }
  function find(c,filter,limit=Infinity){
    validateFilter(filter);
    const result=[];
    for(const r of rows(c,filter)){const doc=decode(r.data);if(matches(doc,filter)){result.push(doc);if(result.length>=limit)break;}}
    return result;
  }
  function unique(c,row,id,index){
    if(!index.opts.unique || index.opts.partialFilterExpression&&!matches(row,index.opts.partialFilterExpression))return;
    const values=Object.keys(index.spec).map(k=>get(row,k)??null);
    if(values.some(Array.isArray))fail('multikey unique index');
    statement('INSERT INTO unique_values VALUES(?,?,?,?)').run(c,index.name,key(values),id);
  }
  function write(c,row,insert){
    row._id??=new ObjectId();const id=key(row._id);
    const blob=encode(row);if(blob.byteLength>8*1024*1024)throw Error('Local document size limit exceeded.');
    try{
      if(insert)statement('INSERT INTO docs(collection,id,data) VALUES(?,?,?)').run(c,id,blob);
      else{
        statement('UPDATE docs SET data=? WHERE collection=? AND id=?').run(blob,c,id);
        statement('DELETE FROM unique_values WHERE collection=? AND doc=?').run(c,id);
      }
      for(const ix of indexes(c))unique(c,row,id,ix);
    }catch(e){if([1555,2067].includes(e.errcode))throw duplicate();throw e;}
    return row;
  }
  function update(c,filter,changes,opts){
    for(const [op,data] of Object.entries(changes)){
      if(!['$set','$unset','$setOnInsert','$inc','$addToSet','$pull'].includes(op))fail(op);
      for(const path of Object.keys(data))fields(path);
    }
    const old=find(c,filter,1)[0];
    if(!old&&!opts.upsert)return {old:null,updated:null};
    const newRow=old?decode(encode(old)):{};
    if(!old)for(const [k,v] of Object.entries(filter))if(!k.startsWith('$')&&(v==null||typeof v!=='object'||v instanceof ObjectId))set(newRow,k,v);
    apply(newRow,changes,!old);return {old:old??null,updated:write(c,newRow,!old)};
  }
  const db={
    client:{startSession(){return {withTransaction:tx,endSession:async()=>{}};}},
    listCollections(){return {hasNext:()=>run(()=>!!statement('SELECT 1 FROM docs LIMIT 1').get())};},
    collection(c){
      if(!collections.has(c))fail('collection '+c);
      return {
        createIndex(spec,opts={}){
          return tx(()=>{
            const name=opts.name??Object.entries(spec).map(([k,v])=>k+'_'+v).join('_');
            const declaration={name,spec,opts};
            const prior=indexes(c).find(ix=>ix.name===name);
            if(prior){if(JSON.stringify(prior.spec)!==JSON.stringify(spec)||JSON.stringify(prior.opts)!==JSON.stringify(opts))fail('conflicting index definition');return name;}
            if(Object.keys(opts).some(k=>!['name','unique','partialFilterExpression','expireAfterSeconds'].includes(k)))fail('index options');
            for(const [p,dir] of Object.entries(spec)){fields(p);if(dir!==1&&dir!==-1)fail('index type');}
            statement('INSERT INTO declarations VALUES(?,?,?,?)').run(c,name,JSON.stringify(spec),JSON.stringify(opts));
            if(opts.unique)for(const r of find(c,{}))unique(c,r,key(r._id),declaration);
            return name;
          });
        },
        findOne(filter={},opts={}){return run(()=>{const d=find(c,filter,1)[0];return d?project(d,opts.projection):null;});},
        find(filter={},opts={}){
          let sort={},max=Infinity;
          const cursor={
            sort(s){for(const [k,dir] of Object.entries(s)){fields(k);if(dir!==1&&dir!==-1)fail('sort direction');}sort=s;return cursor;},limit(n){if(!Number.isSafeInteger(n)||n<0)fail('limit');max=n||Infinity;return cursor;},
            toArray(){return run(()=>{
              const sorted=Object.keys(sort).length>0;
              const all=find(c,filter,sorted?Infinity:max);
              if(sorted)all.sort((a,b)=>{for(const [k,dir] of Object.entries(sort)){const av=scalar(get(a,k)),bv=scalar(get(b,k));if(av!==bv)return (av<bv?-1:1)*dir;}return 0;});
              return all.slice(0,max).map(d=>project(d,opts.projection));
            });}
          };return cursor;
        },
        countDocuments(filter={}){return run(()=>find(c,filter).length);},
        insertOne(doc){return tx(()=>({insertedId:write(c,{...doc},true)._id}));},
        insertMany(docs){return tx(()=>{for(const doc of docs)write(c,{...doc},true);return {insertedCount:docs.length};});},
        updateOne(filter,changes,opts={}){return tx(()=>{const {old,updated}=update(c,filter,changes,opts);return {matchedCount:old?1:0,modifiedCount:old&&!eq(old,updated)?1:0,upsertedId:old?null:updated?._id??null};});},
        findOneAndUpdate(filter,changes,opts={}){return tx(()=>{const {old,updated}=update(c,filter,changes,opts);return opts.returnDocument==='after'?updated:old;});},
        deleteOne(filter){return tx(()=>{const old=find(c,filter,1)[0];if(old)statement('DELETE FROM docs WHERE collection=? AND id=?').run(c,key(old._id));return {deletedCount:old?1:0};});},
        deleteMany(filter){return tx(()=>{const old=find(c,filter);const del=statement('DELETE FROM docs WHERE collection=? AND id=?');for(const row of old)del.run(c,key(row._id));return {deletedCount:old.length};});},
        bulkWrite(ops){return tx(()=>{let modifiedCount=0;for(const op of ops){if(!op.updateOne||Object.keys(op).length!==1)fail('bulk operation');const u=op.updateOne;update(c,u.filter,u.update,{upsert:!!u.upsert});modifiedCount++;}return {modifiedCount};});}
      };
    }
  };
  // Expiry is always checked by the authorization query. This periodically
  // reclaims storage even when nobody returns to an expired preview.
  const expiry=setInterval(()=>void tx(()=>{
    for(const rule of statement('SELECT collection,spec,opts FROM declarations').all()){
      const opts=JSON.parse(rule.opts);if(!Number.isFinite(opts.expireAfterSeconds))continue;
      const field=Object.keys(JSON.parse(rule.spec))[0],cutoff=Date.now()-1000*opts.expireAfterSeconds;
      for(const row of find(rule.collection,{})){const at=get(row,field);if(at instanceof Date && +at<=cutoff)statement('DELETE FROM docs WHERE collection=? AND id=?').run(rule.collection,key(row._id));}
    }
  }).catch(e=>console.error('Local Studio expiry cleanup failed:',e.code??e.name)),60000);
  expiry.unref();
  return {db,async close(){clearInterval(expiry);closed=true;await tail;connection.close();}};
}
