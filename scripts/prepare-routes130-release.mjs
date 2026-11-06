import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';import {parse} from 'acorn';
import {canonicalPagePath130} from '../epikblox-blank/public/site-paths130.js';
const {hash}=createRequire(import.meta.url)('blake3-wasm');
// A repeat run must retain assets already migrated from release129.
const readJSON=async(file,fallback)=>{try{return JSON.parse(await fs.readFile(file));}catch(error){if(error.code==='ENOENT')return fallback;throw error;}};
const manifest=await readJSON('release130-assets-manifest.json',await readJSON('release129-assets-manifest.json')),snapshot=JSON.parse(await fs.readFile('client/runtime-snapshot/manifest.json')),changed=await readJSON('release130-changed-assets.json',[]);
async function asset(key,source){const bytes=Buffer.from(source);for(const base of ['epikblox-blank/public','client/runtime-snapshot','stage130/assets']){await fs.mkdir(path.dirname(base+key),{recursive:true});await fs.writeFile(base+key,bytes);}manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};snapshot.files[key]={type:'text/javascript',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};changed.push(key);}
function navigationLiteral(value){
 if(typeof value!=='string'||!value.startsWith('/new/'))return value;
 const pathname=value.split(/[?#]/,1)[0];if(/\.(?!html(?:$|[?#]))[a-z0-9]{1,10}(?:$|\/)/i.test(pathname))return value;
 if(pathname==='/new/'||pathname==='/new/home'||pathname==='/new/home/')return '/home'+value.slice(pathname.length);
 const first='/'+pathname.split('/')[2];if(!canonicalPagePath130(first))return value;
 return value.slice(4);
}
for(const key of Object.keys(snapshot.files).filter(k=>k.startsWith('/new/')&&k.endsWith('.js')&&k!='/new/page-paths.js'&&k!='/new/navigation-context.js')){
 const original=await fs.readFile('client/runtime-snapshot'+key,'utf8'),edits=[];
 function walk(node,parent){if(!node||typeof node!=='object')return;
  if(node.type==='Literal'&&typeof node.value==='string'){
   const next=navigationLiteral(node.value),predicate=parent?.type==='CallExpression'&&parent.callee?.type==='MemberExpression'&&['startsWith','endsWith','includes'].includes(parent.callee.property?.name);
   if(next!==node.value&&!predicate)edits.push({start:node.start,end:node.end,text:JSON.stringify(next)});
  }
  for(const [name,value]of Object.entries(node)){if(name==='parent')continue;if(Array.isArray(value))for(const v of value)walk(v,node);else if(value&&typeof value==='object')walk(value,node);}
 }
 walk(parse(original,{ecmaVersion:'latest',sourceType:'module'}));
 let next=original;for(const edit of edits.sort((a,b)=>b.start-a.start))next=next.slice(0,edit.start)+edit.text+next.slice(edit.end);
 if(key==='/new/shared-header.js')next=next.replace('link.href = "/new" + href;','link.href = href;');
 if(next!==original){parse(next,{ecmaVersion:'latest',sourceType:'module'});await asset(key,next);}
}
for(const key of ['/site-paths130.js','/site-navigation130.js'])await asset(key,await fs.readFile('epikblox-blank/public'+key,'utf8'));
const unique=[...new Set(changed)];changed.splice(0,changed.length,...unique);
for(const key of changed){await fs.mkdir(path.dirname('stage130/assets'+key),{recursive:true});await fs.copyFile('client/runtime-snapshot'+key,'stage130/assets'+key);}
await fs.writeFile('client/runtime-snapshot/manifest.json',JSON.stringify(snapshot,null,2)+'\n');await fs.writeFile('release130-assets-manifest.json',JSON.stringify(manifest,null,2)+'\n');await fs.writeFile('release130-changed-assets.json',JSON.stringify(changed,null,2)+'\n');
console.log(JSON.stringify({assets:Object.keys(manifest).length,changedAssets:changed.length,changed}));
