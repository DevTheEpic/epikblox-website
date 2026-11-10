import {classicMediaKind, cleanClassicScene, publicClassicScene, registeredAssetId} from './classic-scene.js';
import {importLegacyPng, loadAssetMetadataBatch, loadOwnedAssetByDigest} from './asset-registry.js';
import {loadWorld} from './world-pages.js';

export class PlaceAssetError extends Error {}

function remapImages(scene, uploaded) {
  if (!uploaded.size) return scene;
  const images = {...scene.images};
  for (const sha of uploaded.keys()) delete images[sha];
  const objects = scene.objects.map(item => {
    if (!item.properties.some(([tag,,v]) => tag === 'Content' && uploaded.has(v?.png))) return item;
    const properties = item.properties.map(prop => {
      const [tag,name,v] = prop;
      return tag === 'Content' && uploaded.has(v?.png) ? [tag,name,{url:uploaded.get(v.png).uri}] : prop;
    });
    return {...item,properties};
  });
  return {...scene,objects,images};
}

async function checkReferences(db, scene, session) {
  const uses = new Map();
  for (const item of scene.objects) {
    for (const [tag,name,value] of item.properties) {
      if (tag !== 'Content') continue;
      const id = registeredAssetId(value?.url);
      if (!id) continue;
      const type = classicMediaKind(name), label = item.class + '.' + name;
      if (uses.has(id) && uses.get(id).type !== type)
        throw new PlaceAssetError('Asset '+id+' is used as different media types in '+uses.get(id).label+' and '+label+'.');
      if (!uses.has(id)) uses.set(id,{type,label});
    }
  }
  const ids = [...uses.keys()];
  for (let offset=0; offset<ids.length; offset+=128) {
    const group = ids.slice(offset,offset+128);
    const assets = new Map((await loadAssetMetadataBatch(db,group,{session})).map(asset=>[asset.id,asset]));
    for (const id of group) {
      const {type,label} = uses.get(id), asset = assets.get(id);
      if (!asset) throw new PlaceAssetError(label+' refers to missing Epikblox asset '+id+'. Upload it at /assets/upload.');
      if (asset.type !== type) throw new PlaceAssetError(label+' requires asset type '+type+'. Asset '+id+' is '+asset.type+'.');
    }
  }
}

export async function preparePlaceMedia(db, world, actor, previous, session) {
  const scene = world.classicPlace;
  if (!scene) return world;
  await checkReferences(db,scene,session);
  const digests = Object.keys(scene.images);
  if (!digests.length) return world;
  let priorPublic;
  const uploaded = new Map();
  for (const sha of digests) {
    let asset = await loadOwnedAssetByDigest(db,actor,sha,{session});
    if (!asset && previous) {
      if (!priorPublic) {
        const persisted = await loadWorld(db,previous.world);
        priorPublic = persisted.classicPlace ? publicClassicScene(cleanClassicScene(persisted.classicPlace)).images : {};
      }
      if (Object.hasOwn(priorPublic,sha)) asset = await importLegacyPng(db,{playerId:previous.owner,username:previous.creator},priorPublic[sha],{session});
    }
    if (!asset) throw new PlaceAssetError('Upload the embedded PNG '+sha.slice(0,12)+' at /assets/upload before playing or publishing, then use its Epikblox asset ID.');
    uploaded.set(sha,asset);
  }
  return {...world,classicPlace:remapImages(scene,uploaded)};
}

export async function migratePublishedMedia(db, game) {
  const scene = game.world?.classicPlace;
  if (!scene?.images || !Object.keys(scene.images).length) return game;
  const publicImages = publicClassicScene(cleanClassicScene(scene)).images;
  const actor = {playerId:game.owner,username:game.creator};
  const uploaded = new Map();
  for (const [sha,png] of Object.entries(publicImages)) {
    const known = await loadOwnedAssetByDigest(db,actor,sha);
    uploaded.set(sha,known || await importLegacyPng(db,actor,png));
  }
  return uploaded.size ? {...game,world:{...game.world,classicPlace:remapImages(scene,uploaded)}} : game;
}
