// Keep the public and bundled download cards limited to their icons and buttons.
export function bundleDownloadPage(html){
 html=html.replaceAll('data-epik-bundle','data-epik-installer');
 if(!html.includes('data-epik-installer'))html=html.replace(/(<a class="download-button"[^>]*?)href="[^"]+"([^>]*?)download="[^"]+"/,'$1href="/download/einstall.exe"$2download="einstall.exe" data-epik-installer');
 html=html.replace(/<a class="download-button"[^>]*href="\/download\/Epikblox\.apk"[^>]*>[\s\S]*?<\/a>/,'<button class="download-button" type="button" disabled aria-label="Android download unavailable"><span>Download</span></button>');
 const platforms={windows:'Windows',android:'Android',mac:'Mac',linux:'Linux'};
 html=html.replace(/<section class="download-platform" aria-labelledby="(windows|android|mac|linux)-title">/g,(_match,key)=>'<section class="download-platform" aria-label="'+platforms[key]+' download">');
 html=html.replace(/<h2 id="(?:windows|android|mac|linux)-title">[\s\S]*?<\/h2>/g,'');
 html=html.replace(/<p class="platform-note"[^>]*>[\s\S]*?<\/p>/g,'');
 html=html.replace(/(<button class="download-button"[^>]*disabled[^>]*>[\s\S]*?<span>)\s*Unavailable\s*(<\/span>[\s\S]*?<\/button>)/g,'$1Download$2');
 const bundleTag=/<a\b[^>]*\bdata-epik-installer\b[^>]*>/;
 html=html.replace(bundleTag,tag=>tag.replace(/href="[^"]+"/,'href="/download/einstall.exe"').replace(/download="[^"]+"/,'download="einstall.exe"').replace(/aria-label="[^"]+"/,'aria-label="Download the Epikblox Windows installer"'));
 if(!html.includes('class="windows-release-name"'))html=html.replace(bundleTag,tag=>'<strong class="windows-release-name">Epikblox Windows</strong>\n        '+tag);
 if(!html.includes('windows-download-status'))html=html.replace(/(<a class="download-button"[^>]*data-epik-installer[^>]*>[\s\S]*?<\/a>)/,'$1<span id="windows-download-status" role="status" aria-live="polite" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"></span>');
 if(!html.includes('data-epik-installer')||/Portable ZIP/.test(html)||!html.includes('windows-download-status'))throw Error('Review the Windows download template.');
 if(!html.includes('src="/download/bundle-download.js"'))html=html.replace('</body>','<script type="module" src="/download/bundle-download.js"></script></body>');
 return html;
}
