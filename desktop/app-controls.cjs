const {SITE,safeWebURL}=require('./routing.cjs');
function bindUpdateIPC({ipcMain,getWindow,getUpdates,onContinueStartup=()=>false}){
 const authorized=event=>{const contents=getWindow()?.webContents;return !!contents&&event.sender===contents&&event.senderFrame===contents.mainFrame&&safeWebURL(event.senderFrame.url)?.origin===SITE;};
 const actions={state:()=>getUpdates()?.getState(),check:()=>{getUpdates()?.check();return true;},install:()=>getUpdates()?.applyWhenSafe()||false,continue:()=>onContinueStartup()};
 for(const [name,action] of Object.entries(actions))ipcMain.handle('epik:update-'+name,event=>{if(!authorized(event))throw Error('Unavailable');return action();});
}
function configureWindowControls(win){
 win.on('system-context-menu',event=>event.preventDefault());
 win.webContents.on('context-menu',event=>event.preventDefault());
 win.on('enter-full-screen',()=>win.setFullScreen(false));
 win.webContents.on('enter-html-full-screen',()=>win.setFullScreen(false));
 win.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&(input.key==='F11'||(input.alt&&input.key==='Enter')))event.preventDefault();});
}
module.exports={bindUpdateIPC,configureWindowControls};
