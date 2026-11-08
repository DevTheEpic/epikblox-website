const clone=structuredClone;
const at=(o,k)=>k.split('.').reduce((v,p)=>v?.[p],o);
function set(o,k,v){const keys=k.split('.');let t=o;for(const p of keys.slice(0,-1))t=t[p]??={};t[keys.at(-1)]=clone(v);}
const scalar=v=>v instanceof Date?v.getTime():v;
function matches(row,q){return Object.entries(q).every(([k,v])=>{
 if(k==='$and')return v.every(x=>matches(row,x));if(k==='$or')return v.some(x=>matches(row,x));
 const value=at(row,k),got=scalar(value);
 if(v&&typeof v==='object'&&!(v instanceof Date)&&!(v instanceof RegExp))return Object.entries(v).every(([op,w])=>{
  if(['$gt','$lt','$gte','$lte'].includes(op)&&w instanceof Date&&!(value instanceof Date))return false;
  if(op==='$in')return Array.isArray(value)?value.some(n=>w.includes(n)):w.includes(value);
  if(op==='$gt')return got>scalar(w);if(op==='$lt')return got<scalar(w);if(op==='$gte')return got>=scalar(w);if(op==='$lte')return got<=scalar(w);
  if(op==='$ne')return value!==w;if(op==='$exists')return (value!==undefined)===w;if(op==='$type')return typeof value===w;
  if(op==='$not')return !new RegExp(w).test(value);throw Error('Unsupported query '+op);
 });
 return v===null?value==null:Array.isArray(value)?value.includes(v):got===scalar(v);
});}
function project(row,p){if(!p)return clone(row);
 if(Object.values(p).every(v=>!v)){const out=clone(row);for(const k of Object.keys(p)){const parts=k.split('.'),leaf=parts.pop();const parent=parts.reduce((v,key)=>v?.[key],out);if(parent)delete parent[leaf];}return out;}
 const out={_id:row._id};for(const [k,v] of Object.entries(p))if(v&&at(row,k)!==undefined)set(out,k,at(row,k));return out;}
export function memoryDB(seed){
 let committed=clone(seed),tail=Promise.resolve();const indexes=[];
 const db={get rows(){return committed;},failWrite:null,client:{startSession(){return {store:null,async withTransaction(fn){let release;const previous=tail;tail=new Promise(r=>release=r);await previous;this.store=clone(committed);try{const result=await fn();committed=this.store;return result;}finally{this.store=null;release();}},async endSession(){}};}},collection(name){
  const rows=options=>{const store=options?.session?.store||committed;return store[name]??=[];};
  const check=(row,all)=>{if(all.some(r=>r!==row&&(r._id===row._id||indexes.some(i=>i.name===name&&i.options.unique&&Object.keys(i.keys).every(k=>at(r,k)===at(row,k))))))throw Object.assign(Error('Duplicate'),{code:11000});};
  const c={async createIndex(keys,options={}){indexes.push({name,keys,options});rows();},async findOne(q={},o={}){const r=rows(o).find(r=>matches(r,q));return r?project(r,o.projection):null;},find(q={},o={}){let r=rows(o).filter(r=>matches(r,q));const cursor={sort(order){r.sort((a,b)=>{for(const [k,d] of Object.entries(order)){const x=scalar(at(a,k)),y=scalar(at(b,k));if(x!==y)return (x<y?-1:1)*d;}return 0;});return cursor;},limit(n){r=r.slice(0,n);return cursor;},async toArray(){return r.map(row=>project(row,o.projection));}};return cursor;},
  async updateOne(q,u,o={}){db.failWrite?.(name,u);let index=rows(o).findIndex(r=>matches(r,q)),existed=index>=0;let row=existed?clone(rows(o)[index]):clone(q);if(!existed&&!o.upsert)return {matchedCount:0};if(!existed)for(const [k,v] of Object.entries(u.$setOnInsert||{}))set(row,k,v);for(const [k,v] of Object.entries(u.$set||{}))set(row,k,v);for(const [k,v] of Object.entries(u.$inc||{}))set(row,k,(at(row,k)||0)+v);for(const [k,v] of Object.entries(u.$max||{}))set(row,k,Math.max(at(row,k)||0,v));for(const k of Object.keys(u.$unset||{})){const keys=k.split('.'),parent=at(row,keys.slice(0,-1).join('.'));if(parent)delete parent[keys.at(-1)];}for(const [k,v] of Object.entries(u.$addToSet||{})){const values=at(row,k)||[];if(!values.includes(v))set(row,k,[...values,v]);}for(const [k,v] of Object.entries(u.$pull||{}))set(row,k,(at(row,k)||[]).filter(x=>v?.$in?!v.$in.includes(x):x!==v));check(row,rows(o).filter((r,i)=>i!==index));if(existed)rows(o)[index]=row;else rows(o).push(row);return {matchedCount:existed?1:0};},
  async updateMany(q,u,o={}){const found=rows(o).filter(r=>matches(r,q));for(const row of found)await c.updateOne({_id:row._id},u,o);return {matchedCount:found.length};},
  async findOneAndUpdate(q,u,o={}){await c.updateOne(q,u,o);return c.findOne(q,o);},async insertOne(r,o={}){db.failWrite?.(name,r);check(r,rows(o));rows(o).push(clone(r));return {insertedId:r._id};},async deleteOne(q,o={}){const i=rows(o).findIndex(r=>matches(r,q));if(i<0)return {deletedCount:0};rows(o).splice(i,1);return {deletedCount:1};},async countDocuments(q={},o={}){return rows(o).filter(r=>matches(r,q)).length;}};return c;
 }};return db;
}
