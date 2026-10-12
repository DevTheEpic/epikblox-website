const {app,BrowserWindow,Menu,shell,session}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {SITE,safeWebURL,isGameLocation,createRouter}=require('./routing.cjs');
const {autoUpdater}=require('electron-updater');
const {installUpdates}=require('./updates.cjs');
const {createDesktopNetwork}=require('./network.cjs');
const {communityGamePage}=require('./community-template.cjs');
app.setName('Epikblox');
let updates;
let win,playing=false;
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
 app.whenReady().then(async()=>{
  const ses=session.fromPartition('persist:epikblox');
  ses.setUserAgent(ses.getUserAgent()+' EpikbloxApp/Desktop/'+app.getVersion());
  // Drop stale immutable assets after an app upgrade, preserving account cookies.
  const versionFile=path.join(app.getPath('userData'),'installed-version');
  let previous='';try{previous=fs.readFileSync(versionFile,'utf8');}catch{}
  if(previous!==app.getVersion()){await ses.clearCache();fs.mkdirSync(path.dirname(versionFile),{recursive:true});fs.writeFileSync(versionFile,app.getVersion());}
  const engineRoot=path.join(__dirname,'engine'),manifest=JSON.parse(fs.readFileSync(path.join(engineRoot,'manifest.json'),'utf8'));
  await ses.protocol.handle('https',createRouter({engineRoot,manifest,renderCommunity:communityGamePage,gameHTML:fs.readFileSync(path.join(__dirname,'game.html'),'utf8'),remoteFetch:createDesktopNetwork(ses)}));
  const permitted=(url,permission)=>{const u=safeWebURL(url);return u?.origin===SITE&&['fullscreen','pointerLock','keyboardLock'].includes(permission);};
  ses.setPermissionRequestHandler((contents,permission,callback,details)=>callback(permitted(details.requestingUrl||contents.getURL(),permission)));
  ses.setPermissionCheckHandler((contents,permission,origin)=>permitted(origin||contents?.getURL(),permission));
  function createWindow(){
   win=new BrowserWindow({title:'Epikblox',width:1280,height:800,minWidth:360,minHeight:480,show:false,backgroundColor:'#ffffff',icon:path.join(__dirname,'icon.ico'),autoHideMenuBar:true,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,allowRunningInsecureContent:false,spellcheck:false}});
   Menu.setApplicationMenu(null);
   const openExternal=value=>{const u=safeWebURL(value);if(u)shell.openExternal(u.href).catch(()=>{});};
   for(const event of ['will-navigate','will-redirect'])win.webContents.on(event,(e,url)=>{const u=safeWebURL(url);if(!u||u.origin!==SITE){e.preventDefault();if(u)openExternal(url);}});
   win.webContents.on('did-start-navigation',(_event,url,_inPlace,mainFrame)=>{if(mainFrame)playing=isGameLocation(url);});
   win.webContents.on('did-finish-load',()=>{if(!playing)updates?.applyWhenSafe();});
   win.webContents.setWindowOpenHandler(({url})=>{const u=safeWebURL(url);if(u?.origin===SITE)win.loadURL(u.href);else if(u)openExternal(u.href);return{action:'deny'};});
   win.webContents.on('will-attach-webview',event=>event.preventDefault());
   win.webContents.on('page-title-updated',event=>{event.preventDefault();win.setTitle('Epikblox');});
   win.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&input.key==='F11'){event.preventDefault();win.setFullScreen(!win.isFullScreen());}});
   win.once('ready-to-show',()=>win.show());win.on('closed',()=>{win=null;playing=false;});
   win.loadURL(SITE+'/home/');
  }
  createWindow();updates=installUpdates({updater:autoUpdater,app,isPlaying:()=>playing,getWindow:()=>win});app.on('activate',()=>{if(!win)createWindow();});
 }).catch(error=>{console.error('Epikblox startup failed:',error);app.quit();});
 app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
}
