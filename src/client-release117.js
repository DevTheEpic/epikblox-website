// Supported-client policy for the native C++ shell and Rust player.
export function currentNativeClient117(agent='') {
  const rust=/(?:^|\s)EpikbloxNativeRust\/(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z0-9.]+)?(?:\s|$)/.exec(agent);
  if(rust){const parts=rust.slice(1,4).map(Number);if(parts.every(Number.isSafeInteger)&&(parts[0]>0||parts[1]>=4))return true;}
  const match=/(?:^|\s)EpikbloxNativeShell\/(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z0-9.]+)?(?:\s|$)/.exec(agent);
  if(!match)return false;
  const parts=match.slice(1,4).map(Number);
  return parts.every(Number.isSafeInteger)&&(parts[0]>0||parts[1]>=3);
}
export function retiredClient117(request,{enabled=false,downloadURL='/new/download/'}={}) {
  if(!enabled)return null;
  const path=new URL(request.url).pathname;
  if(path!=='/api/multiplayer-ticket')return null;
  if(currentNativeClient117(request.headers.get('User-Agent')||''))return null;
  // This selects supported client behavior, not account authorization. The
  // existing session, moderation and signed-ticket checks still run afterwards.
  return Response.json({error:'This EpikBlox app has been retired. Install the new EpikBlox Client to join games.',code:'CLIENT_UPDATE_REQUIRED',downloadURL},{status:426,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
export function newDownload117(html,sha256) {
  if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('Invalid release digest.');
  const target='/download/Epikblox-'+sha256+'.exe';
  return html.replace(/href=(['"])\/download\/Epikblox(?:-[a-f0-9]{64})?\.exe\1/g,(_m,quote)=>'href='+quote+target+quote);
}
