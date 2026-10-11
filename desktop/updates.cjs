// Downloads are authenticated by HTTPS and electron-updater's SHA-512 check.
// Never apply while playing/building; installation runs at the next safe exit.
function installUpdates({updater,app,isPlaying,getWindow,delay=15000,interval=15*60*1000,platform=process.platform}){
 let ready=false,busy=false,stopped=false;
 updater.autoDownload=true;updater.autoInstallOnAppQuit=true;updater.allowDowngrade=false;updater.disableDifferentialDownload=true;
 function apply(){if(stopped||!ready||isPlaying())return false;ready=false;getWindow()?.setProgressBar(-1);updater.quitAndInstall(true,true);return true;}
 const downloaded=()=>{ready=true;getWindow()?.setProgressBar(-1);if(!isPlaying())apply();};
 const error=()=>{getWindow()?.setProgressBar(-1);};
 updater.on('update-downloaded',downloaded);updater.on('error',error);
 updater.on('download-progress',progress=>{if(!isPlaying())getWindow()?.setProgressBar(Math.max(0,Math.min(1,progress.percent/100)));});
 async function check(){if(stopped||busy||!app.isPackaged||platform!=='win32')return;busy=true;try{await updater.checkForUpdates();}catch{error();}finally{busy=false;}}
 const initial=setTimeout(check,delay),timer=setInterval(check,interval);initial.unref?.();timer.unref?.();
 return{check,applyWhenSafe:apply,dispose(){stopped=true;clearTimeout(initial);clearInterval(timer);updater.removeListener('update-downloaded',downloaded);updater.removeListener('error',error);}};
}
module.exports={installUpdates};
