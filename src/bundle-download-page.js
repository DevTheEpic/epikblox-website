// Apply the same download controls to the public and bundled website pages.
export function bundleDownloadPage(html){
 if(!html.includes('data-epik-bundle'))html=html.replace(/(<a class="download-button"[^>]*?)href="[^"]+"([^>]*?)download="[^"]+"/,'$1href="/download/Epikblox.zip"$2download="Epikblox.zip" data-epik-bundle');
 html=html.replace(/Windows (?:10\/11 )?64-bit(?: · [^<]+)?/,'Windows 10/11 64-bit · Epikblox.zip');
 html=html.replace(/<p class="platform-note"><a href="\/download\/EpikBlox-[^"]+-Portable\.zip">Portable ZIP<\/a>[\s\S]*?<\/p>/,'');
 if(!html.includes('windows-download-status'))html=html.replace(/(<p class="platform-note">Windows 10\/11 64-bit[^<]*<\/p>)/,'$1<p class="platform-note">Extract the ZIP, then open EpikBlox.exe. Uninstall.exe removes the app and its local data.</p><p class="platform-note" id="windows-download-status" role="status" aria-live="polite"></p>');
 html=html.replace(/<a class="download-button"[^>]*href="\/download\/Epikblox\.apk"[^>]*>[\s\S]*?<\/a>/,'<button class="download-button" type="button" disabled aria-label="Android download unavailable"><span>Unavailable</span></button>');
 html=html.replace('Android 9 or newer · Online app','Android download unavailable');
 if(!html.includes('data-epik-bundle')||/Portable ZIP/.test(html)||!html.includes('windows-download-status'))throw Error('Review the Windows download template.');
 if(!html.includes('src="/download/bundle-download.js"'))html=html.replace('</body>','<script type="module" src="/download/bundle-download.js"></script></body>');
 return html;
}
