// Opt-in local diagnostics. No account fields, request URLs, or remote telemetry.
const fs=require('node:fs/promises'),path=require('node:path');
function createProfiler(app,enabled=process.env.EPIKBLOX_PROFILE==='1'){
 const counters={},samples=[],started=Date.now();let timer,writing=false;
 const output=()=>{if(!enabled||writing)return;writing=true;void fs.writeFile(path.join(app.getPath('userData'),'performance.json'),JSON.stringify({version:app.getVersion(),packaged:app.isPackaged,platform:process.platform,electron:process.versions.electron,started,counters,samples},null,2)).catch(()=>{}).finally(()=>{writing=false;});};
 const sample=()=>{samples.push({elapsed:Date.now()-started,processes:app.getAppMetrics().map(({type,cpu,memory})=>({type,cpu,memory}))});if(samples.length>180)samples.shift();output();};
 if(enabled){timer=setInterval(sample,5000);timer.unref?.();app.once('will-quit',()=>{clearInterval(timer);output();});}
 return {metric(event){if(!enabled)return;counters[event.name]=(counters[event.name]||0)+1;if(event.bytes)counters.bytes=(counters.bytes||0)+event.bytes;},update(state){if(enabled){samples.push({elapsed:Date.now()-started,update:state.phase});if(samples.length>180)samples.shift();}},dispose(){clearInterval(timer);output();}};
}
module.exports={createProfiler};
