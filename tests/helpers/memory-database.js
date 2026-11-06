import {ObjectId} from 'mongodb';
const scalar=v=>v instanceof ObjectId?v.toHexString():v instanceof Date?v.getTime():v;
const at=(row,key)=>key.split('.').reduce((v,k)=>v?.[k],row);
const clone=v=>v instanceof ObjectId?new ObjectId(v):v instanceof Date?new Date(v):Array.isArray(v)?v.map(clone):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,clone(x)])):v;
function set(row,key,value){const parts=key.split('.');let target=row;for(const part of parts.slice(0,-1))target=target[part]??={};target[parts.at(-1)]=clone(value);}
function matches(row,query){return Object.entries(query).every(([key,want])=>{
  if(key==='$or')return want.some(q=>matches(row,q));
  if(key==='$and')return want.every(q=>matches(row,q));
  const raw=at(row,key),got=scalar(raw);
  if(want&&typeof want==='object'&&!(want instanceof ObjectId)&&!(want instanceof Date))return Object.entries(want).every(([op,v])=>{
    const value=scalar(v);
    if(['$gt','$gte','$lt','$lte'].includes(op)&&v instanceof Date&&!(raw instanceof Date))return false;
    if(op==='$gt')return got>value;if(op==='$gte')return got>=value;if(op==='$lt')return got<value;if(op==='$lte')return got<=value;
    if(op==='$ne')return v===null?raw!=null:got!==value;
    if(op==='$exists')return (raw!==undefined)===v;if(op==='$type')return typeof raw===v;
    if(op==='$not')return !new RegExp(v).test(raw);if(op==='$regex')return new RegExp(v).test(raw);if(op==='$in')return v.some(x=>Array.isArray(raw)?raw.some(item=>scalar(item)===scalar(x)):got===scalar(x));
    throw new Error('Unsupported fixture operation '+op);
  });
  return want===null?raw==null:Array.isArray(raw)?raw.some(item=>scalar(item)===scalar(want)):got===scalar(want);
});}
function project(row,p){if(!p)return clone(row);if(!Object.values(p).some(Boolean)){const result=clone(row);for(const key of Object.keys(p)){const keys=key.split('.');let target=result;for(const k of keys.slice(0,-1))target=target?.[k];if(target)delete target[keys.at(-1)];}return result;}const result={};for(const [k,v] of Object.entries(p))if(v&&at(row,k)!==undefined)set(result,k,at(row,k));if(p._id!==0)result._id=clone(row._id);return result;}
function expression(row,value){if(value?.$eq)return scalar(expression(row,value.$eq[0]))===scalar(expression(row,value.$eq[1]));if(value?.$cond){const [condition,yes,no]=value.$cond;return expression(row,condition)?expression(row,yes):expression(row,no);}if(typeof value==='string'&&value.startsWith('$'))return at(row,value.slice(1));if(value?.$ifNull){const [a,b]=value.$ifNull;return expression(row,a)??expression(row,b);}return value;}
const duplicate=()=>Object.assign(new Error('Duplicate key'),{code:11000});
export function memoryDatabase(seed={}){
  let committed=clone(seed),tail=Promise.resolve();
  const indexes=[];
  const db={indexes,get rows(){return committed;},failWrite:null,
    client:{startSession(){return {store:null,async withTransaction(callback){
      let release;const previous=tail;tail=new Promise(resolve=>{release=resolve;});await previous;
      this.store=clone(committed);
      try{const result=await callback();committed=this.store;return result;}finally{this.store=null;release();}
    },async endSession(){}};}},
    collection(name){
      const rows=options=>{const store=options?.session?.store||committed;return store[name]??=[];};
      const check=(row,documents)=>{
        for(const index of indexes.filter(index=>index.name===name&&index.options?.unique)){
          const filter=index.options.partialFilterExpression;
          if(filter&&!matches(row,filter))continue;
          if(documents.some(other=>other!==row&&(!filter||matches(other,filter))&&Object.keys(index.spec).every(key=>scalar(at(other,key))===scalar(at(row,key)))))throw duplicate();
        }
        if(documents.some(other=>other!==row&&(scalar(other._id)===scalar(row._id)||name==='users'&&(
          other.usernameKey===row.usernameKey||row.playerId!==undefined&&other.playerId===row.playerId)||name==='publishedGames'&&row.placeId!==undefined&&other.placeId===row.placeId)))throw duplicate();
      };
      const collection={
        async createIndex(spec,options={}){
          const indexName=options.name||Object.entries(spec).map(([key,value])=>key+'_'+value).join('_');
          const normalized={...options,name:indexName};
          const withoutName=value=>JSON.stringify(Object.fromEntries(Object.entries(value).filter(([key])=>key!=='name').sort(([a],[b])=>a.localeCompare(b))));
          const previous=indexes.find(index=>index.name===name&&(index.options.name===indexName||JSON.stringify(index.spec)===JSON.stringify(spec)&&withoutName(index.options)===withoutName(normalized)));
          if(previous){
            if(previous.options.name!==indexName||JSON.stringify(previous.spec)!==JSON.stringify(spec)||withoutName(previous.options)!==withoutName(normalized))throw Object.assign(new Error('Index already exists with different name or options: '+previous.options.name),{code:85});
            return indexName;
          }
          indexes.push({name,spec:clone(spec),options:clone(normalized)});return indexName;
        },
        find(query={},options={}){
          let found=rows(options).filter(row=>matches(row,query));
          const cursor={sort(spec){found.sort((a,b)=>{for(const [key,direction] of Object.entries(spec)){const x=scalar(at(a,key)),y=scalar(at(b,key));if(x!==y)return (x<y?-1:1)*direction;}return 0;});return cursor;},limit(n){found=found.slice(0,n);return cursor;},async toArray(){return found.map(row=>project(row,options.projection));}};
          return cursor;
        },
        async findOne(query={},options={}){const row=rows(options).find(row=>matches(row,query));return row?project(row,options.projection):null;},
        async insertOne(document,options={}){db.failWrite?.(name,document);const row=clone(document);row._id??=new ObjectId();check(row,rows(options));rows(options).push(row);return {insertedId:clone(row._id)};},
        async insertMany(documents,options={}){for(const document of documents)await collection.insertOne(document,options);return {insertedCount:documents.length};},
        async bulkWrite(operations,options={}){for(const {updateOne} of operations)await collection.updateOne(updateOne.filter,updateOne.update,{...options,upsert:updateOne.upsert});return {modifiedCount:operations.length};},
        async updateOne(query,update,options={}){
          db.failWrite?.(name,update);let row=rows(options).find(row=>matches(row,query));const existed=Boolean(row);
          if(!row){if(!options.upsert)return {matchedCount:0};row=clone(query);row._id??=new ObjectId();for(const [key,value] of Object.entries(update.$setOnInsert||{}))set(row,key,value);}
          const original=row;row=clone(row);
          for(const [key,value] of Object.entries(update.$set||{}))set(row,key,value);
          for(const [key,value] of Object.entries(update.$inc||{}))set(row,key,(at(row,key)||0)+value);
          for(const [key,value] of Object.entries(update.$addToSet||{})){const array=at(row,key)||[];if(!array.some(item=>scalar(item)===scalar(value)))array.push(clone(value));set(row,key,array);}
          for(const [key,value] of Object.entries(update.$pull||{}))set(row,key,(at(row,key)||[]).filter(item=>scalar(item)!==scalar(value)));
          check(row,rows(options).filter(other=>other!==original));if(!existed)rows(options).push(row);else rows(options)[rows(options).indexOf(original)]=row;return {matchedCount:existed?1:0};
        },
        async updateMany(query,update,options={}){const found=rows(options).filter(row=>matches(row,query));for(const row of found)await collection.updateOne({_id:row._id},update,options);return {matchedCount:found.length,modifiedCount:found.length};},
        async findOneAndUpdate(query,update,options={}){const before=await collection.findOne(query,options);await collection.updateOne(query,update,options);return collection.findOne(before?{_id:before._id}:query,options);},
        async deleteMany(query={},options={}){const documents=rows(options);let count=0;for(let i=documents.length-1;i>=0;i--)if(matches(documents[i],query)){documents.splice(i,1);count++;}return {deletedCount:count};},
        async deleteOne(query={}){const documents=rows(),index=documents.findIndex(row=>matches(row,query));if(index<0)return {deletedCount:0};documents.splice(index,1);return {deletedCount:1};},
        async countDocuments(query={}){return rows().filter(row=>matches(row,query)).length;},
        aggregate(pipeline){let result=clone(rows());for(const stage of pipeline){
          if(stage.$match)result=result.filter(row=>matches(row,stage.$match));
          else if(stage.$group){const grouped=new Map();for(const row of result){const key=expression(row,stage.$group._id),encoded=String(scalar(key));const group=grouped.get(encoded)||{_id:clone(key)};for(const [field,operation] of Object.entries(stage.$group)){if(field==='_id')continue;if(operation.$sum!==undefined)group[field]=(group[field]||0)+expression(row,operation.$sum);if(operation.$max!==undefined){const value=expression(row,operation.$max);if(group[field]===undefined||scalar(value)>scalar(group[field]))group[field]=clone(value);}}grouped.set(encoded,group);}result=[...grouped.values()];}
          else throw new Error('Unsupported fixture aggregation');
        }return {async toArray(){return result;}};}
      };return collection;
    }
  };return db;
}
