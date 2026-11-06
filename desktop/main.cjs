const {app,BrowserWindow,Menu,shell,session,ipcMain,net}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {createProfiler}=require('./profiling.cjs');
const {SITE,safeWebURL,isGameLocation,createRouter}=require('./routing.cjs');
const {autoUpdater}=require('electron-updater');
const {installUpdates}=require('./updates.cjs');
const {bindUpdateIPC,configureWindowControls}=require('./app-controls.cjs');
const {createDesktopNetwork}=require('./network.cjs');
const {createRedirectFetch}=require('./redirect-fetch.cjs');
const {communityGamePage}=require('./community-template.cjs');
const {startupHTML,startupScript,createStartupGate}=require('./startup.cjs');
const {createLaunchQueue}=require('./deep-links.cjs');
app.setName('Epikblox');
let updates,startupGate;
let win,playing=false,launchReady=false,resumeGame=null;
const launchQueue=createLaunchQueue({ready:()=>launchReady&&!!win,load:url=>win.loadURL(url)});
launchQueue.receive(process.argv);
app.on('open-url',(event,url)=>{event.preventDefault();launchQueue.receive([url]);});
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',(_event,args)=>{launchQueue.receive(args);if(win){if(win.isMinimized())win.restore();win.focus();}updates?.check();});
 app.whenReady().then(async()=>{
  if(app.isPackaged)app.setAsDefaultProtocolClient('epikblox');
  const profiler=createProfiler(app);
  const ses=session.fromPartition('persist:epikblox');
  ses.setUserAgent(ses.getUserAgent()+' EpikbloxApp/Desktop/'+app.getVersion());
  // Drop stale immutable assets after an app upgrade, preserving account cookies.
  const versionFile=path.join(app.getPath('userData'),'installed-version');
  let previous='';try{previous=fs.readFileSync(versionFile,'utf8');}catch{}
  if(previous!==app.getVersion()){await ses.clearCache();fs.mkdirSync(path.dirname(versionFile),{recursive:true});fs.writeFileSync(versionFile,app.getVersion());}
  const engineRoot=path.join(__dirname,'engine'),manifest=JSON.parse(fs.readFileSync(path.join(engineRoot,'manifest.json'),'utf8'));
  const network=createDesktopNetwork(ses,{manualFetch:createRedirectFetch(ses,options=>net.request(options)),onError:details=>writeUpdateLog('NETWORK',JSON.stringify(details))});
  await ses.protocol.handle('https',createRouter({authenticateGame:async request=>{const r=await network(new Request(SITE+'/api/me',{headers:request.headers}));if(!r.ok)throw Error('Account service unavailable');return(await r.json()).loggedIn===true;},engineRoot,manifest,onMetric:profiler.metric,renderCommunity:game=>communityGamePage(game,{app:true}),startupHTML,startupScript,gameHTML:fs.readFileSync(path.join(__dirname,'game.html'),'utf8'),remoteFetch:network}));
  const permitted=(url,permission)=>{const u=safeWebURL(url);return u?.origin===SITE&&['pointerLock','keyboardLock'].includes(permission);};
  ses.setPermissionRequestHandler((contents,permission,callback,details)=>callback(permitted(details.requestingUrl||contents.getURL(),permission)));
  ses.setPermissionCheckHandler((contents,permission,origin)=>permitted(origin||contents?.getURL(),permission));
  function createWindow(){
   win=new BrowserWindow({title:'Epikblox',width:1280,height:800,minWidth:360,minHeight:480,show:false,fullscreenable:false,backgroundColor:'#ffffff',icon:path.join(__dirname,'icon.ico'),autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),devTools:false,session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,allowRunningInsecureContent:false,spellcheck:false,backgroundThrottling:true}});
   Menu.setApplicationMenu(null);
   configureWindowControls(win);
   const openExternal=value=>{const u=safeWebURL(value);if(u)shell.openExternal(u.href).catch(()=>{});};
   for(const event of ['will-navigate','will-redirect'])win.webContents.on(event,(e,url)=>{const u=safeWebURL(url);if(u?.origin===SITE&&u.pathname==='/api/account/discord/browser'){e.preventDefault();openExternal(SITE+'/account?discord=browser#discord-settings');return;}if(!u||u.origin!==SITE){e.preventDefault();if(u)openExternal(url);}});
   win.webContents.on('did-start-navigation',(_event,url,_inPlace,mainFrame)=>{if(mainFrame){playing=isGameLocation(url);if(playing)resumeGame=url;}});
   win.webContents.on('did-finish-load',()=>{if(playing){resumeGame=null;return;}if(resumeGame&&/^\/(?:new\/)?(?:home|games)\/?$/.test(new URL(win.webContents.getURL()).pathname)){const target=resumeGame;resumeGame=null;win.loadURL(target);return;}updates?.applyWhenSafe();});
   win.webContents.setWindowOpenHandler(({url})=>{const u=safeWebURL(url);if(u?.origin===SITE)win.loadURL(u.href);else if(u)openExternal(u.href);return{action:'deny'};});
   win.webContents.on('will-attach-webview',event=>event.preventDefault());
   win.webContents.on('page-title-updated',event=>{event.preventDefault();win.setTitle('Epikblox');});
   win.once('ready-to-show',()=>win.show());win.on('closed',()=>{win=null;playing=false;});
   if(app.isPackaged&&process.platform==='win32')win.loadURL(SITE+'/__app/startup');
   else{launchReady=true;if(!launchQueue.flush())win.loadURL(SITE+'/new/games/');}
  }
  bindUpdateIPC({ipcMain,getWindow:()=>win,getUpdates:()=>updates,onContinueStartup:()=>startupGate?.continue()||false});
  autoUpdater.setFeedURL({provider:'generic',url:SITE+'/download/',useMultipleRangeRequest:false});
  autoUpdater.requestHeaders={'Cache-Control':'no-cache'};
  const updateLog=path.join(app.getPath('userData'),'updates.log');
  let logWrites=Promise.resolve(),pendingLogs=0;
  const writeUpdateLog=(level,...items)=>{if(pendingLogs>=32)return;pendingLogs++;const line=new Date().toISOString()+' '+level+' '+items.map(item=>item instanceof Error?item.message:String(item)).join(' ')+'\n';logWrites=logWrites.then(async()=>{const size=(await fs.promises.stat(updateLog).catch(()=>null))?.size||0;if(size>131072)await fs.promises.writeFile(updateLog,'');await fs.promises.appendFile(updateLog,line);}).catch(()=>{}).finally(()=>pendingLogs--);};
  const logger={info:(...items)=>writeUpdateLog('INFO',...items),warn:(...items)=>writeUpdateLog('WARN',...items),error:(...items)=>writeUpdateLog('ERROR',...items),debug:()=>{}};
  autoUpdater.logger=logger;logger.info('Installed app version:',app.getVersion(),'Packaged:',app.isPackaged);
  createWindow();updates=installUpdates({updater:autoUpdater,app,isPlaying:()=>playing,getWindow:()=>win,delay:app.isPackaged&&process.platform==='win32'?null:1500,logger,onState:state=>{startupGate?.observe(state);profiler.update(state);if(win&&!win.isDestroyed())win.webContents.send('epik:update-state',state);}});
  if(app.isPackaged&&process.platform==='win32')startupGate=createStartupGate({updates,onContinue:()=>{if(win&&!win.isDestroyed()){launchReady=true;if(!launchQueue.flush())win.loadURL(SITE+'/new/games/');}}});
  app.on('before-quit',()=>startupGate?.dispose());app.on('activate',()=>{if(!win)createWindow();});
 }).catch(error=>{console.error('Epikblox startup failed:',error);app.quit();});
 app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
}
