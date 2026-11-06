import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {hash} from 'blake3-wasm';
import {loadThumbnailTextures} from '../src/thumbnail-textures.js';
import {renderGameThumbnail,GAME_CAMERAS} from '../src/game-thumbnail.js';
const source=process.argv[2];if(!source)throw Error('Pass the multiplayer-server directory containing the actual map JSON files.');
const reference=JSON.parse(await readFile(new URL('../release62-assets-manifest.json',import.meta.url),'utf8'));
const output=new URL('../epikblox-blank/public/assets/places/',import.meta.url);await mkdir(output,{recursive:true});
const provenance=[];
const textures=await loadThumbnailTextures(path=>readFile(new URL('../epikblox-blank/public'+path,import.meta.url)));
for(const id of Object.keys(GAME_CAMERAS)){
 const file=id==='crossroads'?'/map.json':'/maps/'+id+'.json';
 const bytes=await readFile(source+file),assetHash=hash(bytes.toString('base64')+'json').toString('hex').slice(0,32);
 if(assetHash!==reference[file]?.hash)throw Error('Map differs from the published map manifest: '+file);
 const map=JSON.parse(bytes);map.gameId=id;
 const start=performance.now(),image=await renderGameThumbnail(map,{width:800,height:450,textures});await writeFile(new URL(id+'.png',output),image);
 provenance.push({game:id,map:file,publishedMapHash:assetHash,mapSha256:createHash('sha256').update(bytes).digest('hex'),camera:GAME_CAMERAS[id],thumbnailSha256:createHash('sha256').update(image).digest('hex')});
 console.log(id,Math.round(performance.now()-start)+'ms',image.length+' bytes, published map verified');
}
await writeFile(new URL('../thumbnail-render-provenance.json',import.meta.url),JSON.stringify({source:'Actual EpikBlox map geometry, verified against the deployed asset manifest',maps:provenance},null,2)+'\n');
