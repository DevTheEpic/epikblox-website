// Reuse the website's templates and HTML transforms at package time.
import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath}from'node:url';
import{createHash}from'node:crypto';import{parse}from'acorn';
import{cleanPageHTML130,canonicalPagePath130}from'../src/site-routes130.js';
import{transformNewPageHTML}from'../src/new-page-routing.js';
import{socialPresentation}from'../src/social-presentation.js';
import{header124HTML}from'../src/header124.js';
import{searchPageHTML125}from'../src/search-page125.js';
import{renderBuildPage}from'../src/build-page.js';import{renderAdminPage}from'../src/admin-page.js';
import{renderInventoryPage}from'../src/inventory.js';import{communityGamePage}from'../src/community-game-page.js';
import{appealsPage}from'../src/appeals.js';import{banPage}from'../src/moderation.js';
import{handleAvatarView75}from'../src/avatar-view75.js';
import{bundleDownloadPage}from'../src/bundle-download-page.js';
const root=path.dirname(fileURLToPath(import.meta.url)),dir=path.join(root,'ui'),origin='https://epikblox-website.justusguy421.workers.dev';
const manifest=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'))),navbar=await fs.readFile(path.join(dir,'new/navbar.html'),'utf8');
const add=async(key,source)=>{await fs.mkdir(path.dirname(dir+key),{recursive:true});await fs.writeFile(dir+key,source);manifest.files[key]={type:key.endsWith('.js')?'text/javascript':key.endsWith('.css')?'text/css':'text/html'};};
const avatarEnv={ASSETS:{async fetch(request){const key=new URL(request.url).pathname;return new Response(await fs.readFile(dir+key),{headers:{'Content-Type':'text/javascript'}});}}};
for(const key of ['/avatar-preview.js','/pages/character.js','/new/client/pages/character.js'])if(manifest.files[key]){const response=await handleAvatarView75(new Request(origin+key),avatarEnv);if(response.headers.get('X-Epik-Avatar-View')!=='86')throw Error('Could not bundle the production avatar fixes: '+key);await add(key,await response.text());}
function absoluteImports(source,key){const edits=[];for(const n of parse(source,{ecmaVersion:'latest',sourceType:'module'}).body){if(n.source&&typeof n.source.value==='string'&&n.source.value.startsWith('.')){const u=new URL(n.source.value,origin+key);edits.push({start:n.source.start,end:n.source.end,text:JSON.stringify(u.pathname+u.search)});}}for(const e of edits.reverse())source=source.slice(0,e.start)+e.text+source.slice(e.end);return source;}
let hub=await fs.readFile(path.join(root,'../epikblox-blank/public/build/hub.js'),'utf8');
const branch=parse(hub,{ecmaVersion:'latest',sourceType:'module'}).body.find(n=>n.type==='IfStatement'&&n.test.type==='Identifier'&&n.test.name==='id');
if(!branch?.alternate)throw Error('The website Build hub changed; review its native launch integration.');
hub=hub.slice(0,branch.start)+hub.slice(branch.alternate.start+1,branch.alternate.end-1)+hub.slice(branch.end);
hub=hub.replace(/import\s*\{createBuildLoading\}[^;]+;/,'');
await add('/new/build/hub.js',absoluteImports(hub,'/build/hub.js'));
await add('/new/checkout/index.html',await fs.readFile(path.join(root,'../epikblox-blank/public/new/checkout/index.html'),'utf8'));
await add('/download/download.css',await fs.readFile(path.join(root,'../epikblox-blank/public/download/download.css'),'utf8'));
await add('/new/download/index.html',bundleDownloadPage(await fs.readFile(dir+'/new/download/index.html','utf8')));
await add('/download/bundle-download.js',await fs.readFile(path.join(root,'../epikblox-blank/public/download/bundle-download.js'),'utf8'));
await add('/_native/inventory.html',renderInventoryPage());
await add('/_native/build.html',renderBuildPage());
await add('/_native/admin.html',renderAdminPage({username:''},{manageSignups:true}));
await add('/_native/appeals.html',await appealsPage().text());
let banned=await banPage({username:'',moderation:{ban:{reason:'',note:'',issuedAt:'1970-01-01',expiresAt:null}}}).text();
banned=banned.replace('<main>','<p id="native-ban-status" role="status">Loading account status…</p><main style="display:none">').replace('</body>','<script type="module" src="/_native/banned-page.js"></script></body>');
await add('/new/banned/index.html',banned);await add('/_native/banned-page.js',await fs.readFile(path.join(root,'src/banned-page.js'),'utf8'));
let community=communityGamePage({name:'Loading game…',creator:'',ratingId:'',playURL:'/games',thumbnail:''},{app:true});
community=community.replace(/<script\b[^>]*src="\/pages\/game\.js[^>]*><\/script>/,'<script type="module" src="/_native/community-page.js"></script>');
await add('/_native/community.html',community);
await add('/_native/community-page.js',await fs.readFile(path.join(root,'src/community-page.js'),'utf8'));
for(const key of Object.keys(manifest.files).filter(k=>k.endsWith('.html')&&!k.startsWith('/assets/'))){
 let html=await fs.readFile(dir+key,'utf8');
 const native=key.startsWith('/_native/'),route=native?key.includes('inventory')?'/inventory':key.includes('community')?'/games/community/native':key.includes('build')?'/build':key.includes('admin')?'/admin':'/appeals':canonicalPagePath130(key)||key;
 html=transformNewPageHTML(html,{route:key.slice(1),navbar});
 html=html.replace(/<link\b[^>]*href=["']\/classic-theme\.css[^>]*>/g,'').replace(/<script\b[^>]*src=["']\/game-ui-2017\.js[^>]*><\/script>/g,'');
 if(key.includes('inventory'))html=html.replace('</main>','</main><script>const id=location.pathname.match(/\\/users\\/(\\d+)\\/inventory/);if(id)document.querySelector("[data-inventory-player]").dataset.inventoryPlayer=id[1];</script>');
 const response=await socialPresentation(new Request(origin+route),new Response(html,{headers:{'Content-Type':'text/html'}}));
 html=cleanPageHTML130(searchPageHTML125(header124HTML(await response.text())),origin);
 html=html.replace(/<script\b[^>]*src=["']\/game-ui-2017\.js[^>]*><\/script>/g,'');
 await fs.writeFile(dir+key,html);
}
// Resolve every static dependency of the active HTML pages into this bundle.
const queue=[];const seen=new Set(),types={'.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.ico':'image/x-icon','.ttf':'font/ttf','.woff':'font/woff','.woff2':'font/woff2'};
function enqueue(value,base){try{if(value==='three')value='/vendor/three/build/three.module.js';else if(value.startsWith('three/addons/'))value='/vendor/three/addons/'+value.slice(13);else if(!value.startsWith('/')&&!value.startsWith('.')&&!/^https?:/.test(value))return;const u=new URL(value,origin+base);if(u.origin===origin&&!u.pathname.startsWith('/api/'))queue.push(u.pathname);}catch{}}
for(const key of Object.keys(manifest.files).filter(k=>(k.startsWith('/new/')||k.startsWith('/_native/'))&&k.endsWith('.html'))){const html=await fs.readFile(dir+key,'utf8');for(const m of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["']/g))enqueue(m[1],key);}
while(queue.length){const key=queue.pop();if(seen.has(key))continue;seen.add(key);let bytes;
 if(!manifest.files[key]){
  bytes=await fs.readFile(path.join(root,'../epikblox-blank/public',key));
  if(key.endsWith('.js'))bytes=Buffer.from(absoluteImports(bytes.toString(),key));
  await add(key,bytes);manifest.files[key].type=types[path.extname(key)]||'application/octet-stream';
 }else bytes=await fs.readFile(dir+key);
 if(key.endsWith('.js')){for(const n of parse(bytes.toString(),{ecmaVersion:'latest',sourceType:'module'}).body)if(n.source&&typeof n.source.value==='string')enqueue(n.source.value,key);}
 if(key.endsWith('.css'))for(const m of bytes.toString().matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/g))if(!m[1].startsWith('data:'))enqueue(m[1],key);
}
for(const[key,item]of Object.entries(manifest.files)){const bytes=await fs.readFile(dir+key);item.size=bytes.length;item.sha256=createHash('sha256').update(bytes).digest('hex');delete item.hash;}
await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify(manifest));
console.log('Prepared website HTML using the production presentation functions; account data loads from authenticated APIs.');
