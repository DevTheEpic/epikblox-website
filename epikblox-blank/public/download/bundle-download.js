// Static-chunk downloads avoid spending Worker requests on the large archive.
export async function fetchBundle(fetcher=fetch,cryptoAPI=crypto,progress=()=>{}){
 const response=await fetcher('/download/bundle.json',{cache:'no-store'});if(!response.ok)throw Error('The download is unavailable. Try again.');const m=await response.json();
 if(!['Epikblox64.zip','Epikblox.zip'].includes(m.filename)||!/^[a-f0-9]{64}$/.test(m.sha256)||!Array.isArray(m.parts)||m.parts.length<1||m.parts.length>32||!Number.isSafeInteger(m.size)||m.size<=0)throw Error('Invalid download information.');
 const blobs=[];let size=0;
 for(let i=0;i<m.parts.length;i++){
  const p=m.parts[i];if(p.path!==`/download/bundles/${m.sha256}/part-${String(i).padStart(3,'0')}.bin`||!Number.isSafeInteger(p.size)||p.size<1||p.size>25*1024*1024||!/^[a-f0-9]{64}$/.test(p.sha256))throw Error('Invalid download information.');
  const r=await fetcher(p.path);if(!r.ok)throw Error('The download was interrupted. Try again.');const bytes=await r.arrayBuffer();
  const digest=[...new Uint8Array(await cryptoAPI.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');if(bytes.byteLength!==p.size||digest!==p.sha256)throw Error('Download verification failed. Try again.');
  blobs.push(bytes);size+=bytes.byteLength;progress(Math.round(size/m.size*100));
 }
 if(size!==m.size)throw Error('The download is incomplete. Try again.');return new Blob(blobs,{type:'application/zip'});
}
if(typeof document!=='undefined'){
 const button=document.querySelector('a[data-epik-installer],a[data-epik-bundle]');
 if(button){
  button.href='/download/einstall.exe';
  button.download='einstall.exe';
  button.addEventListener('click',()=>{
   const status=document.getElementById('windows-download-status');
   if(status)status.textContent='Downloading';
  });
 }
}
