const completed=new WeakMap();
// Cache successful setup per database connection, never across databases. A
// failed index operation is retried; unique and TTL indexes still gate writes.
export async function ensureDatabaseSetup(database,name,setup){
  let names=completed.get(database);
  if(!names){names=new Map();completed.set(database,names);}
  if(!names.has(name)){
    const work=Promise.resolve().then(setup);
    names.set(name,work);
    work.catch(()=>{if(names.get(name)===work)names.delete(name);});
  }
  await names.get(name);
}
