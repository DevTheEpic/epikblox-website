// electron-builder emits this small, fixed update schema. Fail closed rather
// than publishing a stale feed beside a different installer (including when a
// local installer is supplied with EPIKBLOX_WINDOWS_EXE).
export function validateWindowsUpdateFeed(feed,{size,sha512}){
 const version=/^version:\s*['"]?(\d+\.\d+\.\d+)['"]?\s*$/m.exec(feed)?.[1];
 if(!version)throw Error('Windows update feed has no valid release version.');
 const hashes=[...feed.matchAll(/^\s*sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?\s*$/gm)].map(match=>match[1]);
 if(!hashes.length||hashes.some(hash=>hash!==sha512))throw Error('Windows update feed SHA-512 does not match its installer.');
 const sizes=[...feed.matchAll(/^[ \t]+size:[ \t]*([^\r\n]*)$/gm)].map(match=>match[1].trim());
 // Pinned electron-builder's ordinary NSIS feed omits size. SHA-512 still
 // validates all installer bytes; check optional size metadata when supplied.
 if(sizes.some(value=>!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)!==size))throw Error('Windows update feed size does not match its installer.');
 const urls=[...feed.matchAll(/^\s*(?:-\s*)?(?:url|path):\s*['"]?([^'"\s]+)['"]?\s*$/gm)].map(match=>match[1]);
 if(!urls.length||urls.some(value=>value!=='Epikblox.exe'))throw Error('Windows update feed points at an unexpected installer.');
 return{version};
}
