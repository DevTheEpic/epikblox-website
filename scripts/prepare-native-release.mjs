// Stage the already-tested Windows release without rebuilding or replacing it.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {hash} from 'blake3-wasm';
import {cleanPageHTML130} from '../src/site-routes130.js';

const root=process.cwd(),version=process.argv[2],origin='https://epikblox-website.justusguy421.workers.dev';
if(!/^\d+\.\d+\.\d+$/.test(version||''))throw Error('Usage: node scripts/prepare-native-release.mjs VERSION FILE_DIRECTORY');
const compact=version.replaceAll('.',''),files=path.resolve(process.argv[3]||'../files'),stage=path.resolve('stage-native'+compact);
const read=p=>fs.readFile(path.resolve(root,p),'utf8');
const sha=(bytes,kind='sha256')=>createHash(kind).update(bytes).digest(kind==='sha512'?'base64':'hex');
const settings=JSON.parse(await read('website-assets.json'));
const baseline=await fs.readFile(path.resolve(settings.baseline));
if(sha(baseline)!==settings.baselineSha256)throw Error('The existing asset baseline changed.');
const manifest=JSON.parse(baseline),changed={},sources={};
await fs.mkdir(stage,{recursive:true});
async function asset(key,bytes){
 if(typeof bytes==='string')bytes=Buffer.from(bytes);
 const destination=path.join(stage,'assets',key);
 await fs.mkdir(path.dirname(destination),{recursive:true});await fs.writeFile(destination,bytes);
 manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};
 changed[key]=manifest[key];sources[key]=destination;
}
const installer=await fs.readFile(path.join(files,`EpikBlox-${version}-Setup.exe`));
const portable=await fs.readFile(path.join(files,`EpikBlox-${version}-Portable.zip`));
const sums=await fs.readFile(path.join(files,`EpikBlox-${version}-SHA256SUMS.txt`));
for(const line of sums.toString().trim().split(/\r?\n/)){
 const [digest,name]=line.trim().split(/\s+/);const bytes=name.endsWith('-Setup.exe')?installer:name.endsWith('-Portable.zip')?portable:null;
 if(!bytes||sha(bytes)!==digest)throw Error('Release checksum mismatch: '+name);
}
if(installer.subarray(0,2).toString()!=='MZ'||installer.length>25*1024*1024||portable.length>25*1024*1024)throw Error('Invalid static Windows release.');
const digest=sha(installer),portableDigest=sha(portable),installerURL=`/download/EpikBlox-${version}-Setup.exe`,portableURL=`/download/EpikBlox-${version}-Portable.zip`,sumsURL=`/download/EpikBlox-${version}-SHA256SUMS.txt`;
for(const key of [installerURL,'/download/Epikblox.exe',`/download/Epikblox-${digest}.exe`])await asset(key,installer);
await asset(portableURL,portable);await asset(sumsURL,sums);
const part=`/download/releases/${digest}/part-000.bin`;await asset(part,installer);
const release={version:'1.290.11430',nativeVersion:version,runtime:'native-rust-raylib',websitePages:true,sameWindowGameplay:true,size:installer.length,sha256:digest,sha512:sha(installer,'sha512'),parts:[{path:part,size:installer.length}],installerURL,portable:{url:portableURL,size:portable.length,sha256:portableDigest},checksumsURL:sumsURL};
for(const key of ['/download/windows.json',`/download/releases/${digest}/windows.json`])await asset(key,JSON.stringify(release));

// The historical Electron feed and immutable releases remain unchanged in the
// existing baseline. Rust players do not consume that updater channel.

// Reuse the website's download template, styles, fonts and navigation. Keep its
// essential resources on Static Assets so downloading does not spend API quota.
const aliasPrefix=`/download/page-assets/${version}`,aliases=new Map();
function alias(value,base='/'){
 if(!value||/^(?:data:|https?:|#)/i.test(value))return value;
 const url=new URL(value,new URL(base,origin)),key=url.pathname;
 if(!manifest[key])throw Error('Missing website resource: '+key);
 const target=aliasPrefix+key;
 manifest[target]={...manifest[key]};changed[target]=manifest[target];aliases.set(target,key);
 return target+url.search+url.hash;
}
const styles=['/epikfont.css','/responsive.css','/site.css','/download/download.css','/shared-footer.css','/new/fonts.css','/new/site-2016.css','/new/site-2016-nav.css','/social.css','/community-ui.css','/site-controls.css','/theme-toggle.css','/rating-colors.css','/site-icons.css','/policy.css','/search115.css','/new/header124.css','/new/search125.css'];
let css='';
for(const file of styles){
 let text=await read('epikblox-blank/public'+file);
 text=text.replace(/@import\s+(?:url\([^)]*\)|['"][^'"]+['"])\s*;/g,'');
 text=text.replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/g,(_m,_q,value)=>`url("${alias(value,file)}")`);
 css+='\n'+text;
}
let html=cleanPageHTML130(await read('epikblox-blank/public/new/download/index.html'),origin);
html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<link\b[^>]*rel=['"]stylesheet['"][^>]*>/gi,'');
html=html.replace(/(<(?:img|link)\b[^>]*\s(?:src|href)=)(['"])([^'"]+)\2/gi,(_m,p,q,value)=>p+q+alias(value)+q);
html=html.replace('href="/download/Epikblox.exe"',`href="${installerURL}"`).replace('download="Epikblox.exe"',`download="EpikBlox-${version}-Setup.exe"`);
html=html.replace('Windows 64-bit · Automatic updates',`Windows 10/11 64-bit · Version ${version}</p><p class="platform-note"><a href="${portableURL}">Portable ZIP</a> · <a href="${sumsURL}">SHA-256 checksums</a>`);
html=html.replace(/<a class="download-button" href="\/download\/Epikblox\.apk"[^>]*>[\s\S]*?<\/a>/,'<button class="download-button" type="button" disabled aria-label="Android download unavailable"><span>Unavailable</span></button>').replace('Android 9 or newer · Online app','Android download unavailable');
const theme=await read('epikblox-blank/public/new/theme.js'),navigation=(await read('epikblox-blank/public/new/site-navigation.js')).replace('export function installNavigation','function installNavigation');
const social=await read('epikblox-blank/public/social.js');
const logoStart=social.indexOf(' function installLogoFilter(){'),logoEnd=social.indexOf(' installLogoFilter();',logoStart);
if(logoStart<0||logoEnd<0)throw Error('The shared logo filter was not found.');
const logo='const doc=document;'+social.slice(logoStart,logoEnd+' installLogoFilter();'.length);
if(/<\/script/i.test(theme+navigation+logo)||/<\/style/i.test(css))throw Error('Unsafe inline resource terminator.');
html=html.replace(/(<form\b[^>]*id="navbar-universal-search"[^>]*action=")[^"]*/, '$1/search');
html=html.replace('</head>',`<style>${css}</style><script>${theme}</script></head>`).replace('</body>',`<script>${navigation}\n${logo}\ninstallNavigation(document.getElementById('site-header'));document.querySelectorAll('[data-year]').forEach(e=>e.textContent=new Date().getFullYear());</script></body>`);
await fs.writeFile(path.resolve('epikblox-blank/public/download/index.html'),html);
await asset('/download/index.html',html);
settings.overrides=settings.overrides.filter(entry=>entry.path!=='/download/index.html');
settings.overrides.push({path:'/download/index.html',source:'epikblox-blank/public/download/index.html'});
const exclusions=['!/download','!/download/','!/download/index.html',`!${installerURL}`,'!/download/Epikblox.exe',`!/download/Epikblox-${digest}.exe`,`!${portableURL}`,`!${sumsURL}`,`!${aliasPrefix}/*`];
settings.config.run_worker_first=[...new Set([...settings.config.run_worker_first,...exclusions])];
const contentTypes={'.ico':'image/x-icon','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff':'font/woff','.woff2':'font/woff2'};
let headers='';
for(const [target,original]of aliases){headers+=`${target}\n  Content-Type: ${contentTypes[path.extname(original)]||'application/octet-stream'}\n  Cache-Control: public, max-age=31536000, immutable\n`;}
for(const key of ['/download','/download/','/download/index.html'])headers+=`${key}\n  Content-Type: text/html; charset=utf-8\n  Cache-Control: no-store\n`;
for(const key of [installerURL,'/download/Epikblox.exe',`/download/Epikblox-${digest}.exe`])headers+=`${key}\n  Content-Type: application/octet-stream\n  Content-Disposition: attachment; filename="EpikBlox-${version}-Setup.exe"\n  Cache-Control: ${key==='/download/Epikblox.exe'?'no-store':'public, max-age=31536000, immutable'}\n`;
headers+=`${portableURL}\n  Content-Type: application/zip\n  Content-Disposition: attachment; filename="EpikBlox-${version}-Portable.zip"\n  Cache-Control: public, max-age=31536000, immutable\n`;
// Replace headers for mutable aliases once, retaining old versioned downloads.
const mutable=new Set(['/download','/download/','/download/index.html','/download/Epikblox.exe']);
const currentStart=`# Native Windows ${version} downloads`,currentEnd=`# End Native Windows ${version} downloads`;
let previousHeaders=settings.config._headers;
const sectionStart=previousHeaders.indexOf(currentStart),sectionEnd=previousHeaders.indexOf(currentEnd);
if(sectionStart>=0&&sectionEnd>=sectionStart)previousHeaders=previousHeaders.slice(0,sectionStart)+previousHeaders.slice(sectionEnd+currentEnd.length);
let skip=false;
previousHeaders=previousHeaders.split('\n').filter(line=>{
 if(line.startsWith('/'))skip=mutable.has(line.trim());
 else if(line.startsWith('#'))skip=false;
 return !skip;
}).join('\n').trimEnd();
settings.config._headers=previousHeaders+'\n'+currentStart+'\n'+headers+currentEnd+'\n';
const baselineName=`release-native${compact}-assets-manifest.json`,newBaseline=JSON.stringify(manifest);
await fs.writeFile(path.resolve(baselineName),newBaseline);
settings.baseline=baselineName;settings.baselineSha256=sha(newBaseline);
await fs.writeFile(path.resolve('website-assets.json'),JSON.stringify(settings,null,2)+'\n');
const wrangler=JSON.parse(await read('wrangler.jsonc'));wrangler.vars.CLIENT117_INSTALLER_SHA256=digest;
await fs.writeFile(path.resolve('wrangler.jsonc'),JSON.stringify(wrangler,null,2)+'\n');
await fs.writeFile(path.join(stage,'changed.json'),JSON.stringify({manifest:changed,sources,aliases:Object.fromEntries(aliases)},null,2));
await fs.writeFile(path.join(stage,'release.json'),JSON.stringify(release,null,2));
console.log(JSON.stringify({version,installerBytes:installer.length,installerSha256:digest,portableBytes:portable.length,changedAssets:Object.keys(changed).length,baselineAssets:Object.keys(manifest).length}));
