const blocked=[/^\/assets\/2008\//,/^\/assets\/terrain105\//,/^\/assets\/avatar\/r15\//,/^\/assets\/bodies90\//,/^\/assets\/animations\//,/^\/img\/Surfaces-Roblox90\.png$/, /^\/src\/Avatar-2008\.glb$/, /^\/src\/Plain(?:%20| )Sky\.png$/, /^\/textures\/sky\/night-cross\.png$/, /^\/reference\//,/\.dds$/i];
const media=/\.(?:glb|gltf|fbx|obj|png|jpe?g|webp|gif|mp3|wav|ogg|dds)$/i;
function auditAssets(manifest,provenance={}){
 const errors=[];
 for(const key of Object.keys(manifest.files||manifest)){
  if(blocked.some(rule=>rule.test(key))){errors.push({path:key,reason:'Imported engine archive asset or source requiring replacement'});continue;}
  if(media.test(key)&&!['user-provided','epikblox-original','licensed-third-party'].includes(provenance[key]?.origin))errors.push({path:key,reason:'Media origin not reviewed'});
 }
 return errors;
}
function assertAssets(manifest,provenance){const errors=auditAssets(manifest,provenance);if(errors.length)throw Error('Asset review blocks packaging: '+errors.length+' assets. First: '+errors[0].path);}
module.exports={auditAssets,assertAssets};
