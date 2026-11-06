// electron-builder 26.15.3 already contains this NSIS extraction path for macOS.
// Use its own parser on Linux too: the build does not need to execute the
// temporary Windows uninstaller generator or depend on a Wine socket service.
const path=require('node:path'),fs=require('node:fs/promises');
const {build,Platform,Arch}=require('electron-builder');
const {NsisTarget}=require('app-builder-lib/out/targets/nsis/NsisTarget.js');
const {UninstallerReader,nsisTemplatesDir}=require('app-builder-lib/out/targets/nsis/nsisUtil.js');
const {verifyWindowsIcon}=require('./windows-icon.cjs');
const archive=require('app-builder-lib/out/targets/archive.js'),originalArchive=archive.archive;
archive.archive=(format,outFile,dir,options={})=>originalArchive(format,outFile,dir,{...options,excluded:[...(options.excluded||[]),'.Epikblox.exe.*','.electron.exe.*']});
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
 await verifyWindowsIcon(uninstallerPath,path.join(this.packager.projectDir,'icon.ico'));
 await this.packager.signIf(uninstallerPath);
 delete defines.BUILD_UNINSTALLER;defines.UNINSTALLER_OUT_FILE=uninstallerPath;
 return{script,isCustomScript:false};
};
const versionArg=process.argv.slice(2).find(arg=>arg.startsWith('-c.extraMetadata.version='));
const version=versionArg?.split('=')[1];
if(version&&!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid release version');
build({...(process.env.EPIKBLOX_PREPACKAGED?{prepackaged:process.env.EPIKBLOX_PREPACKAGED}:{}),targets:Platform.WINDOWS.createTarget(['nsis'],Arch.x64),publish:'never',config:{
 ...(version?{extraMetadata:{version}}:{}),
 ...(process.env.EPIKBLOX_OUTPUT?{directories:{output:process.env.EPIKBLOX_OUTPUT}}:{}),
 afterSign:async context=>{
  for(const name of await fs.readdir(context.appOutDir))if(/^\.(?:Epikblox|electron)\.exe\./.test(name))await fs.rm(path.join(context.appOutDir,name),{force:true});
  if(context.electronPlatformName==='win32')console.info('Verified Windows app icon',await verifyWindowsIcon(path.join(context.appOutDir,`${context.packager.appInfo.productFilename}.exe`),path.join(context.packager.projectDir,'icon.ico')));
 }
}})
 .then(async artifacts=>{for(const artifact of artifacts)if(artifact.endsWith('.exe'))console.info('Verified Windows installer icon',await verifyWindowsIcon(artifact,path.join(__dirname,'icon.ico')));})
 .catch(error=>{console.error(error);process.exitCode=1;})
 .finally(()=>{NsisTarget.prototype.computeScriptAndSignUninstaller=original;});
