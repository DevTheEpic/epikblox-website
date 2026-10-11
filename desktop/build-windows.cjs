// electron-builder 26.15.3 already contains this NSIS extraction path for macOS.
// Use its own parser on Linux too: the build does not need to execute the
// temporary Windows uninstaller generator or depend on a Wine socket service.
const path=require('node:path'),fs=require('node:fs/promises');
const {build,Platform,Arch}=require('electron-builder');
const {NsisTarget}=require('app-builder-lib/out/targets/nsis/NsisTarget.js');
const {UninstallerReader,nsisTemplatesDir}=require('app-builder-lib/out/targets/nsis/nsisUtil.js');
const original=NsisTarget.prototype.computeScriptAndSignUninstaller;
if(process.platform==='linux')NsisTarget.prototype.computeScriptAndSignUninstaller=async function(defines,commands,installerPath,sharedHeader,archs){
 if(this.options.script)throw Error('The Linux extractor requires the standard NSIS installer template.');
 const script=await fs.readFile(path.join(nsisTemplatesDir,'installer.nsi'),'utf8');
 const uninstallerPath=path.join(this.outDir,path.basename(installerPath,'.exe')+'__uninstaller.exe');
 defines.BUILD_UNINSTALLER=null;defines.UNINSTALLER_OUT_FILE=path.win32.join('Z:',uninstallerPath);
 await this.executeMakensis(defines,commands,sharedHeader+await this.computeFinalScript(script,false,archs));
 await UninstallerReader.exec(installerPath,uninstallerPath);
 const bytes=await fs.readFile(uninstallerPath);
 if(bytes.length<16384||bytes.subarray(0,2).toString()!=='MZ')throw Error('Invalid extracted uninstaller.');
 await this.packager.signIf(uninstallerPath);
 delete defines.BUILD_UNINSTALLER;defines.UNINSTALLER_OUT_FILE=uninstallerPath;
 return{script,isCustomScript:false};
};
const versionArg=process.argv.slice(2).find(arg=>arg.startsWith('-c.extraMetadata.version='));
const version=versionArg?.split('=')[1];
if(version&&!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid release version');
build({targets:Platform.WINDOWS.createTarget(['nsis'],Arch.x64),publish:'never',...(version?{config:{extraMetadata:{version}}}:{})})
 .catch(error=>{console.error(error);process.exitCode=1;})
 .finally(()=>{NsisTarget.prototype.computeScriptAndSignUninstaller=original;});
