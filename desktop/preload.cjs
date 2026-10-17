const {contextBridge,ipcRenderer}=require('electron');
if(process.isMainFrame)contextBridge.exposeInMainWorld('epikAppUpdates',Object.freeze({
 state:()=>ipcRenderer.invoke('epik:update-state'),
 check:()=>ipcRenderer.invoke('epik:update-check'),
 install:()=>ipcRenderer.invoke('epik:update-install'),
 continueStartup:()=>ipcRenderer.invoke('epik:update-continue'),
 subscribe:callback=>{if(typeof callback!=='function')return()=>{};const listener=(_event,state)=>callback(state);ipcRenderer.on('epik:update-state',listener);return()=>ipcRenderer.removeListener('epik:update-state',listener);},
}));
