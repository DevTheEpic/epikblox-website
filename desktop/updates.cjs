// Keep the check and its download as one operation; failed downloads retry too.
function installUpdates({updater,app,isPlaying,getWindow,onState=()=>{},logger=console,delay=1500,interval=15*60*1000,retryDelay=60000,platform=process.platform}){
 let ready=false,busy=false,stopped=false,retryTimer=null;
 let state={phase:'idle',version:app.getVersion?.()||'',available:'',percent:0,message:'Updates are checked automatically.'};
 const publish=patch=>{state={...state,...patch};onState({...state});};
 updater.autoDownload=true;updater.autoInstallOnAppQuit=true;updater.allowDowngrade=false;updater.disableDifferentialDownload=true;updater.disableWebInstaller=true;
 function scheduleRetry(){if(stopped||retryTimer)return;retryTimer=setTimeout(()=>{retryTimer=null;check();},retryDelay);retryTimer.unref?.();}
 function error(err){if(stopped)return;if(state.phase==='installing')ready=true;getWindow()?.setProgressBar(-1);logger.warn?.('Epikblox update failed',err?.code||err?.message||'Unknown error');publish({phase:'error',message:'Update could not finish. Retrying automatically; you can also retry now.'});scheduleRetry();}
 function apply(){
  if(stopped||!ready)return false;
  if(isPlaying()){publish({phase:'ready',message:'Update ready. Return to Home to install it.'});return false;}
  ready=false;publish({phase:'installing',message:'Installing update. Epikblox will reopen.'});getWindow()?.setProgressBar(-1);
  try{updater.quitAndInstall(true,true);return state.phase==='installing';}catch(err){ready=true;error(err);return false;}
 }
 const handlers={
  'checking-for-update':()=>publish({phase:'checking',message:'Checking for updates…'}),
  'update-available':info=>publish({phase:'downloading',available:info.version,percent:0,message:'Downloading update…'}),
  'update-not-available':()=>publish({phase:'current',message:'Epikblox is up to date.'}),
  'update-downloaded':info=>{if(stopped)return;ready=true;publish({phase:'ready',available:info?.version||state.available,percent:100,message:'Update ready.'});getWindow()?.setProgressBar(-1);apply();},
  'download-progress':progress=>{if(stopped)return;const percent=Math.max(0,Math.min(100,progress.percent));publish({phase:'downloading',percent,message:'Downloading update: '+Math.round(percent)+'%'});if(!isPlaying())getWindow()?.setProgressBar(percent/100);},
  error,
 };
 for(const [event,handler] of Object.entries(handlers))updater.on(event,handler);
 async function check(){
  if(stopped||busy)return;
  if(!app.isPackaged||platform!=='win32'){publish({phase:'unavailable',message:'Updates are available in the installed Windows app.'});return;}
  if(ready){apply();return;}
  clearTimeout(retryTimer);retryTimer=null;busy=true;publish({phase:'checking',message:'Checking for updates…'});
  try{const result=await updater.checkForUpdates();if(result?.downloadPromise)await result.downloadPromise;}
  catch(err){error(err);}finally{busy=false;}
 }
 const initial=delay===null?null:setTimeout(check,delay),timer=setInterval(check,interval);initial?.unref?.();timer.unref?.();
 return{check,getState:()=>({...state}),applyWhenSafe:apply,dispose(){stopped=true;clearTimeout(initial);clearInterval(timer);clearTimeout(retryTimer);for(const [event,handler] of Object.entries(handlers))updater.removeListener(event,handler);}};
}
module.exports={installUpdates};
