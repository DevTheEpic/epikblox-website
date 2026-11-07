// Reuse the website's templates and HTML transforms at package time.
import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath}from'node:url';
import{createHash}from'node:crypto';
import{cleanPageHTML130,canonicalPagePath130}from'../src/site-routes130.js';
import{transformNewPageHTML}from'../src/new-page-routing.js';
import{socialPresentation}from'../src/social-presentation.js';
import{header124HTML}from'../src/header124.js';
import{searchPageHTML125}from'../src/search-page125.js';
import{renderBuildPage}from'../src/build-page.js';import{renderAdminPage}from'../src/admin-page.js';
import{renderInventoryPage}from'../src/inventory.js';import{communityGamePage}from'../src/community-game-page.js';
import{appealsPage}from'../src/appeals.js';
const root=path.dirname(fileURLToPath(import.meta.url)),dir=path.join(root,'ui'),origin='https://epikblox-website.justusguy421.workers.dev';
const manifest=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'))),navbar=await fs.readFile(path.join(dir,'new/navbar.html'),'utf8');
const add=async(key,source)=>{await fs.mkdir(path.dirname(dir+key),{recursive:true});await fs.writeFile(dir+key,source);manifest.files[key]={type:key.endsWith('.js')?'text/javascript':'text/html'};};
await add('/_native/inventory.html',renderInventoryPage());
await add('/_native/build.html',renderBuildPage());
await add('/_native/admin.html',renderAdminPage({username:''},{manageSignups:true}));
await add('/_native/appeals.html',await appealsPage().text());
let community=communityGamePage({name:'Loading game…',creator:'',ratingId:'',playURL:'/games',thumbnail:''},{app:true});
community=community.replace(/<script\b[^>]*src="\/pages\/game\.js[^>]*><\/script>/,'<script type="module" src="/_native/community-page.js"></script>');
await add('/_native/community.html',community);
await add('/_native/community-page.js',await fs.readFile(path.join(root,'src/community-page.js'),'utf8'));
for(const key of Object.keys(manifest.files).filter(k=>k.endsWith('.html')&&!k.startsWith('/assets/'))){
 let html=await fs.readFile(dir+key,'utf8');
 const native=key.startsWith('/_native/'),route=native?key.includes('inventory')?'/inventory':key.includes('community')?'/games/community/native':key.includes('build')?'/build':key.includes('admin')?'/admin':'/appeals':canonicalPagePath130(key)||key;
 html=transformNewPageHTML(html,{route:key.slice(1),navbar});
 if(key.includes('inventory'))html=html.replace('</main>','</main><script>const id=location.pathname.match(/\\/users\\/(\\d+)\\/inventory/);if(id)document.querySelector("[data-inventory-player]").dataset.inventoryPlayer=id[1];</script>');
 const response=await socialPresentation(new Request(origin+route),new Response(html,{headers:{'Content-Type':'text/html'}}));
 html=cleanPageHTML130(searchPageHTML125(header124HTML(await response.text())),origin);
 await fs.writeFile(dir+key,html);
}
for(const[key,item]of Object.entries(manifest.files)){const bytes=await fs.readFile(dir+key);item.size=bytes.length;item.sha256=createHash('sha256').update(bytes).digest('hex');delete item.hash;}
await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify(manifest));
console.log('Prepared website HTML using the production presentation functions; account data loads from authenticated APIs.');
