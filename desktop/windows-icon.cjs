// Read the real PE resources after electron-builder's cross-platform resedit
// step. Checking the executable's first group also checks the icon Windows uses
// for its shortcuts, rather than just the BrowserWindow's runtime icon.
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),{createRequire}=require('node:module');
const builderRequire=createRequire(require.resolve('app-builder-lib/package.json'));
const {NtExecutable,NtExecutableResource,Data,Resource}=builderRequire('resedit');
function signature(icon){return createHash('sha256').update(Buffer.from(icon.isRaw()?icon.bin:icon.generate())).digest('hex');}
async function verifyWindowsIcon(executablePath,iconPath){
 const [executableBytes,iconBytes]=await Promise.all([fs.readFile(executablePath),fs.readFile(iconPath)]);
 const expected=Data.IconFile.from(iconBytes).icons.map(icon=>signature(icon.data));
 if(!expected.length)throw Error('The application ICO has no image entries.');
 const executable=NtExecutable.from(executableBytes,{ignoreCert:true}),resources=NtExecutableResource.from(executable);
 const first=Resource.IconGroupEntry.fromEntries(resources.entries)[0];
 const actual=first?.getIconItemsFromEntries(resources.entries).map(signature)||[];
 if(actual.length!==expected.length||expected.some(hash=>!actual.includes(hash)))throw Error(`The native Windows icon does not match icon.ico: ${path.basename(executablePath)}`);
 return{file:path.basename(executablePath),images:actual.length};
}
module.exports={verifyWindowsIcon};
