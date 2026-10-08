import {MongoClient} from 'mongodb';

// This pool belongs to one Durable Object. Ordinary Workers must keep sockets
// request-scoped; sharing them there would create cross-request I/O errors.
export class DatabasePool {
  constructor(env,state,createClient=(uri,options)=>new MongoClient(uri,options)){
    this.env=env;this.state=state;this.createClient=createClient;
    this.client=null;this.connection=null;this.active=0;this.lastUsed=0;
  }
  async use(callback){
    if(!this.env.MONGODB_URI)throw Error('MONGODB_URI secret is missing');
    this.active++;
    try{
      if(!this.connection){
        const client=this.createClient(this.env.MONGODB_URI,{
          maxPoolSize:8,minPoolSize:0,maxIdleTimeMS:30000,waitQueueTimeoutMS:5000,
          serverSelectionTimeoutMS:5000,connectTimeoutMS:5000,
          serverMonitoringMode:'poll',appName:'EpikBlox API'
        });
        this.client=client;
        this.connection=Promise.resolve().then(()=>client.connect()).then(async()=>{
          await this.state.storage.setAlarm(Date.now()+60000);
          return client.db('epikblox');
        }).catch(async error=>{
          this.client=null;this.connection=null;
          await client.close().catch(()=>{});throw error;
        });
      }
      return await callback(await this.connection);
    }finally{this.active--;this.lastUsed=Date.now();}
  }
  async alarm(){
    if(this.active||Date.now()-this.lastUsed<60000){
      await this.state.storage.setAlarm(this.active?Date.now()+60000:Math.max(Date.now()+1000,this.lastUsed+60000));
      return;
    }
    const client=this.client;this.client=null;this.connection=null;
    await client?.close().catch(()=>{});
  }
}
