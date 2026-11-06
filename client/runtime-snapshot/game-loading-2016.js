const panel=document.getElementById('classic-loading-panel');
if(panel&&!panel.querySelector('.loading-place-title')){
 const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
 const title=document.title.replace(/^EpikBlox\s*[–—-]\s*|\s*[–—-]\s*EpikBlox$/gi,'').trim()||'EpikBlox';
 const icon=make('div','loading-place-icon','E');icon.setAttribute('aria-hidden','true');
 const name=make('h2','loading-place-title',title),byline=make('p','loading-place-byline','EpikBlox'),progress=make('div','loading-progress-track');progress.setAttribute('aria-hidden','true');
 panel.prepend(icon,name,byline);document.getElementById('classic-loading-message')?.after(progress);
}
