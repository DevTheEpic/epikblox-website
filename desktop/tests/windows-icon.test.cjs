const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createRequire}=require('node:module');
const builderRequire=createRequire(require.resolve('app-builder-lib/package.json'));
require('electron-builder');
const {NtExecutable}=builderRequire('resedit'),{WinPackager}=require('app-builder-lib/out/winPackager.js');
const {verifyWindowsIcon}=require('../windows-icon.cjs'),config=require('../package.json').build;
test('the unsigned Linux packaging path embeds every source icon in the native executable',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'epikblox-native-icon-')),file=path.join(dir,'Epikblox.exe');
 const icon=path.join(__dirname,'../assets/app-icon.ico');
 try{
  await fs.writeFile(file,Buffer.from(NtExecutable.createEmpty(false,false).generate()));
  await assert.rejects(verifyWindowsIcon(file,icon),/native Windows icon does not match/);
  // Exercise electron-builder's actual pinned resource-edit/sign path, including
  // the production flags. This does not launch or emulate Windows.
  const packager={
   platformSpecificBuildOptions:config.win,forceCodeSigning:false,
   appInfo:{productFilename:'Epikblox',productName:'Epikblox',copyright:'Epikblox',buildVersion:'1.289.36313',getVersionInWeirdWindowsForm:()=> '1.289.36313.0'},
   config:{electronDist:dir},getIconPath:async()=>icon,
   signAndEditResources:WinPackager.prototype.signAndEditResources,
   shouldSignFile:WinPackager.prototype.shouldSignFile,
   // Signing remains disabled, but that must not disable resource editing.
   signIf:async()=>false
  };
  const completed=await WinPackager.prototype.signApp.call(packager,{appOutDir:dir,outDir:dir,arch:1},true);
  assert.equal(completed,true,'afterSign verification is emitted after resource editing');
  assert.deepEqual(await verifyWindowsIcon(file,icon),{file:'Epikblox.exe',images:7});
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('an incomplete native icon fails the packaging verification',async()=>{
 const R=builderRequire('resedit'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'epikblox-incomplete-icon-')),file=path.join(dir,'Epikblox.exe'),icon=path.join(__dirname,'../assets/app-icon.ico');
 try{
  const executable=NtExecutable.createEmpty(false,false),resources=R.NtExecutableResource.from(executable),source=R.Data.IconFile.from(await fs.readFile(icon));
  R.Resource.IconGroupEntry.replaceIconsForResource(resources.entries,1,1033,source.icons.slice(0,1).map(item=>item.data));
  resources.outputResource(executable);await fs.writeFile(file,Buffer.from(executable.generate()));
  await assert.rejects(verifyWindowsIcon(file,icon),/native Windows icon does not match/);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
