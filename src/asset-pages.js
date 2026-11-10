import {handleAssets} from './asset-registry.js';
import {presentationAssets} from './site-presentation.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const style = '.asset-page{max-width:940px;margin:2rem auto;padding:0 1rem}.asset-page h1{margin:.6rem 0}.asset-page nav,.asset-page form{margin:1rem 0}.asset-page nav a{margin-right:1rem}.asset-page label{display:block;font-weight:bold;margin:1rem 0 .3rem}.asset-page input{max-width:100%;box-sizing:border-box}.asset-page input[type=text]{width:28rem;padding:.4rem}.asset-page button{margin-top:.9rem;padding:.4rem 1rem}.asset-list{list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(150px,100%),1fr));gap:1rem;padding:0}.asset-list li{min-width:0;overflow-wrap:anywhere}.asset-list img,.asset-type{display:grid;width:100%;height:100px;object-fit:contain;place-content:center;background:#e9edf0;color:#304458;margin-bottom:.4rem}.asset-list small{display:block}.asset-preview{display:block;max-width:100%;max-height:380px;object-fit:contain;margin:1rem 0}.asset-details{max-width:540px;display:grid;grid-template-columns:max-content 1fr;gap:.5rem 1.4rem}.asset-details dd{margin:0;overflow-wrap:anywhere}.asset-page [role=alert]{padding:.6rem;border-left:3px solid #b03022}';
const types = {image:'Images',sound:'Sounds',mesh:'Meshes'};
const typeName = {image:'Image',sound:'Sound',mesh:'Mesh'};

function page(request, title, body, status=200) {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+' – Epikblox</title><link rel="icon" href="/Epic.ico"><link rel="stylesheet" href="/site.css">'+presentationAssets+'<style>'+style+'</style></head><body><div id="shared-header"></div><main class="site-main asset-page"><h1>'+escape(title)+'</h1>'+body+'</main><script src="/shared-header.js" defer></script></body></html>';
  return new Response(request.method==='HEAD'?null:html,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
function uploadForm(error='') {
  return '<nav><a href="/assets">Asset library</a></nav>'+(error?'<p role="alert">'+escape(error)+'</p>':'')+
    '<form method="post" action="/assets/upload" enctype="multipart/form-data"><label for="asset-name">Asset name</label><input id="asset-name" name="name" type="text" maxlength="80" required><label for="asset-file">File</label><input id="asset-file" name="file" type="file" accept=".png,.wav,.mesh" aria-describedby="formats" required><p id="formats">PNG images up to 512 KiB and 2048 × 2048 pixels, PCM WAV sounds up to 5 MiB and two minutes, or classic .mesh 1.00 files up to 1 MiB and 4096 triangles.</p><p>Uploading adds the file and your creator name to the public asset library.</p><button>Upload asset</button></form>';
}
function assetDetails(a) {
  const content='/api/assets/'+a.id+'/content';
  const preview=a.type==='image'?'<img class="asset-preview" src="'+content+'" width="'+a.width+'" height="'+a.height+'" alt="'+escape(a.name)+'">':a.type==='sound'?'<audio class="asset-preview" controls preload="metadata" src="'+content+'"></audio>':'';
  const dimension=a.type==='image'?'<dt>Dimensions</dt><dd>'+a.width+' × '+a.height+'</dd>':a.type==='sound'?'<dt>Duration</dt><dd>'+a.duration.toFixed(2)+' seconds</dd>':'<dt>Triangles</dt><dd>'+a.triangles+'</dd>';
  return '<nav><a href="/assets">Asset library</a><a href="/assets/upload">Upload an asset</a></nav>'+preview+
    '<dl class="asset-details"><dt>Creator</dt><dd><a href="/users/'+a.creatorId+'">'+escape(a.creator)+'</a></dd><dt>Type</dt><dd>'+typeName[a.type]+'</dd><dt>Asset ID</dt><dd>'+a.id+'</dd>'+dimension+'<dt>File size</dt><dd>'+a.size.toLocaleString('en-US')+' bytes</dd></dl><label for="asset-uri">Studio asset reference</label><input type="text" id="asset-uri" readonly value="'+escape(a.uri)+'"><p><a download href="'+content+'">Download file</a></p>';
}
export const assetPagePath=path=>/^\/assets(?:\/(?:upload|[1-9]\d{0,15}))?\/?$/.test(path);
export async function handleAssetPage(request,env,getUser,useDatabase) {
  const url=new URL(request.url), path=url.pathname.replace(/\/$/,'');
  const upload=path==='/assets/upload';
  if (!['GET','HEAD'].includes(request.method) && !(upload && request.method==='POST')) return new Response(null,{status:405,headers:{Allow:upload?'GET, HEAD, POST':'GET, HEAD'}});
  if(upload && request.method!=='POST'){
    const user=await getUser(request,env);
    return page(request,'Upload an asset',user?uploadForm():'<nav><a href="/assets">Asset library</a></nav><p><a href="/login">Sign in</a> to upload an image, sound or mesh.</p>');
  }
  const apiURL=new URL(upload?'/api/assets':'/api'+path,url);apiURL.search=upload?'':url.search;
  const apiRequest=upload?new Request(apiURL,request):new Request(apiURL,{headers:request.headers});
  const response=await handleAssets(apiRequest,env,getUser,useDatabase);
  const data=await response.json();
  if(!response.ok) return page(request,upload?'Upload an asset':'Asset library',upload?uploadForm(data.error):'<p role="alert">'+escape(data.error)+'</p><a href="/assets">Browse assets</a>',response.status);
  if(upload)return new Response(null,{status:303,headers:{Location:'/assets/'+data.asset.id,'Cache-Control':'no-store'}});
  if(data.asset)return page(request,data.asset.name,assetDetails(data.asset));
  const type=url.searchParams.get('type'), links=[['','All assets'],...Object.entries(types)].map(([key,title])=>'<a '+((type||'')===key?'aria-current="page" ':'')+'href="/assets'+(key?'?type='+key:'')+'">'+title+'</a>').join(' ');
  const rows=data.assets.map(a=>'<li><a href="/assets/'+a.id+'">'+(a.type==='image'?'<img loading="lazy" src="/api/assets/'+a.id+'/content" alt="">':'<span class="asset-type">'+typeName[a.type]+'</span>')+escape(a.name)+'</a><small>by '+escape(a.creator)+'</small></li>').join('');
  return page(request,'Asset library','<a href="/assets/upload">Upload an asset</a><nav aria-label="Asset type">'+links+'</nav>'+(rows?'<ul class="asset-list">'+rows+'</ul>':'<p>No assets in this view yet.</p>')+(data.nextBefore?'<a href="/assets?before='+data.nextBefore+(type?'&amp;type='+type:'')+'">Older assets</a>':''));
}
