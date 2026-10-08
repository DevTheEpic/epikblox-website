import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export function addSiteNavigation(html,navigation){
 return html.replace(/<div\b[^>]*\bid=["']shared-header["'][^>]*>\s*<\/div>/i,()=>navigation);
}
// Public navigation ships with the document. Account controls still come from
// the authenticated, uncached /api/me request after the page is visible.
export async function installSiteNavigation(directory){
 const navigation=await readFile(join(directory,'navbar.html'),'utf8');
 async function visit(folder){
  for(const entry of await readdir(folder,{withFileTypes:true})){
   const path=join(folder,entry.name);
   if(entry.isDirectory())await visit(path);
   else if(entry.isFile()&&/\.html?$/i.test(entry.name)){
    const source=await readFile(path,'utf8'),updated=addSiteNavigation(source,navigation);
    if(updated!==source)await writeFile(path,updated);
   }
  }
 }
 await visit(directory);
}
