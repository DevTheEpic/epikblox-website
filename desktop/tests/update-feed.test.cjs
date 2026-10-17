const test=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
test('published feed must name the exact installer with a matching release version, size and SHA-512',async()=>{
 const {validateWindowsUpdateFeed}=await import('../../scripts/windows-update-feed.mjs');
 const bytes=Buffer.from('MZ installer fixture'),size=bytes.length,sha512=createHash('sha512').update(bytes).digest('base64');
 const feed=`version: 1.289.32000\nfiles:\n  - url: Epikblox.exe\n    sha512: ${sha512}\n    size: ${size}\npath: Epikblox.exe\nsha512: ${sha512}\nreleaseDate: '2026-10-17T20:00:00.000Z'\n`;
 assert.equal(validateWindowsUpdateFeed(feed,{size,sha512}).version,'1.289.32000');
 for(const broken of [feed.replace('version: 1.289.32000','version: invalid'),feed.replace(`size: ${size}`,`size: ${size+1}`),feed.replace('sha512: '+sha512,'sha512: wrong'),feed.replace('url: Epikblox.exe','url: https://other.example/installer.exe')])assert.throws(()=>validateWindowsUpdateFeed(broken,{size,sha512}));
 // A stale top-level digest must fail even if the modern files[] digest is valid.
 assert.throws(()=>validateWindowsUpdateFeed(feed.replace(/sha512: [^\n]+\nreleaseDate/,'sha512: stale\nreleaseDate'),{size,sha512}));
 assert.throws(()=>validateWindowsUpdateFeed(feed.replace(`size: ${size}`,'size: unknown'),{size,sha512}));
});
test('standard pinned electron-builder NSIS feed without optional size metadata remains valid',async()=>{
 const {validateWindowsUpdateFeed}=await import('../../scripts/windows-update-feed.mjs');
 const bytes=Buffer.from('MZ current release fixture'),size=bytes.length,sha512=createHash('sha512').update(bytes).digest('base64');
 // This is the current production feed's exact field structure. The full
 // installer digest, unlike an optional YAML size, covers every byte.
 const feed=`version: 1.286.9706\nfiles:\n  - url: Epikblox.exe\n    sha512: ${sha512}\npath: Epikblox.exe\nsha512: ${sha512}\nreleaseDate: '2026-10-14T05:23:32.000Z'\n`;
 assert.equal(validateWindowsUpdateFeed(feed,{size,sha512}).version,'1.286.9706');
 assert.throws(()=>validateWindowsUpdateFeed(feed.replace('sha512: '+sha512,'sha512: stale'),{size,sha512}));
});
