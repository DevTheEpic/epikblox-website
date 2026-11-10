import {CLASSIC_PART_CLASSES} from './part-limits.js';
import {migratePublishedMedia, PlaceAssetError, preparePlaceMedia} from './classic-media.js';
import {archived,loadWorld,storeWorld} from './world-pages.js';
import {buildWorldToMap, publicBuildWorld, redactBuildWorld} from './build-model.js';
import {buildAccessQuery} from './build-collaboration.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {placeGameId} from './place-ids.js';
import {verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';

export const PUBLIC_WORLD_FORMAT = 1;
const versions = 'publishedPlaceVersions';
const previews = 'studioPlayTests';
// Set only by the loopback development host. It grants a test identity access
// to the current preview instance without adding anyone to the saved project.
export const LOCAL_PREVIEW_SEAT = Symbol('local Studio preview seat');
const ttl = 2 * 60 * 60 * 1000;
const reply = (data, status = 200) => Response.json(data, {status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const missing = () => reply({error:'Game version or play test is unavailable.'}, 404);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const versionId = (placeId, revision) => `${placeId}:${revision}`;

function snapshot(game) {
  const {id, placeId, name, world, owner, creator, partCount, thumbnail, publishedAt} = game;
  const revision = game.revision || 1;
  return {_id:versionId(placeId,revision), id:id || game._id, placeId, revision, name, world, owner, creator, partCount, thumbnail, publishedAt};
}

// Inside the existing publish transaction: concurrent editors may only advance
// the draft once. Leave the private script source in immutable snapshots only.
export async function writePublication(db, session, previous, next, stored=next.world) {
  const archive = db.collection(versions);
  if (previous && !previous.versioned) await archive.insertOne(snapshot(previous), {session});
  await archive.insertOne(snapshot({...next,world:stored}), {session});
  await db.collection('publishedGames').updateOne({_id:next.id}, {$set:{...next, world:await storeWorld(db,redactBuildWorld(next.world),session), versioned:true, publicWorldFormat:PUBLIC_WORLD_FORMAT}}, {upsert:true, session});
}

export function restorePublishedMapParts(world) {
  const refs=world?.classicPartRefs, scene=world?.classicPlace;
  if (!Array.isArray(scene?.objects) || !Array.isArray(refs) || refs.length!==world.parts?.length || !refs.length) return world;
  const inWorkspace=new Set(), outside=new Set();
  for (const entry of scene.objects) {
    if (entry.class==='Workspace' || inWorkspace.has(entry.parent)) inWorkspace.add(entry.id);
    else if (CLASSIC_PART_CLASSES.has(entry.class)) outside.add(entry.id);
  }
  if (!refs.some(id=>outside.has(id))) return world;
  const parts=[], classicPartRefs=[];
  for (let i=0;i<refs.length;i++) {
    if (!outside.has(refs[i])) { parts.push(world.parts[i]); classicPartRefs.push(refs[i]); }
  }
  return {...world,parts,classicPartRefs};
}

export async function readVersion(db, head, revision) {
  if (!head || !positive(revision)) return null;
  const version=!head.versioned && (head.revision||1)===revision?head:await db.collection(versions).findOne({_id:versionId(head.placeId,revision)});
  if (!version) return null;
  const world=await loadWorld(db,version.world);
  return migratePublishedMedia(db,{...version,world:restorePublishedMapParts(world)});
}

export async function hasVersion(db, placeId, revision) {
  const head = await db.collection('publishedGames').findOne({placeId}, {projection:{placeId:1,revision:1}});
  if (!head) return null;
  if ((head.revision || 1) === revision) return true;
  return Boolean(await db.collection(versions).findOne({_id:versionId(placeId, revision)}, {projection:{_id:1}}));
}

export async function startPreview(db, user, draftId, name, world, studioFormat=2) {
  const draft = await db.collection('privateBuildGames').findOne({id:draftId,...buildAccessQuery(user)}, {projection:{id:1,owner:1,requiredStudioFormat:1}});
  if (!draft) return missing();
  if((draft.requiredStudioFormat??2)>studioFormat)return reply({error:"Open this place in the updated Studio to start a test."},409);
  await ensureDatabaseSetup(db,previews,()=>Promise.all([
    db.collection(previews).createIndex({id:1},{name:'studio_preview_id',unique:true}),
    db.collection(previews).createIndex({expiresAt:1},{name:'studio_preview_expiry',expireAfterSeconds:0})
  ]));
  try {
    const previous = Object.keys(world.classicPlace?.images || {}).length ? await db.collection('publishedGames').findOne({_id:draftId}) : null;
    world = await preparePlaceMedia(db,world,user,previous);
  } catch (error) {
    if (error instanceof PlaceAssetError) return reply({error:error.message},400);
    throw error;
  }
  const id = crypto.randomUUID(), expiresAt = new Date(Date.now()+ttl);
  // Each editor owns a single slot. Restarting Play replaces the old snapshot.
  await db.collection(previews).updateOne({_id:user.playerId}, {$set:{id,draftId,name,world:await storeWorld(db,world),expiresAt}}, {upsert:true});
  return reply({id,gameId:'preview:'+id,expiresAt}, 201);
}

async function previewTeam(db, id, includeWorld) {
  const test = await db.collection(previews).findOne({id, expiresAt:{$gt:new Date()}}, includeWorld ? {} : {projection:{world:0}});
  if (!test) return null;
  const draft = await db.collection('privateBuildGames').findOne({id:test.draftId}, {projection:{owner:1,collaborators:1}});
  if (!draft) return null;
  const team = new Set([draft.owner,...(draft.collaborators || [])]);
  // A removed editor's private preview must close for the remaining players.
  return team.has(test._id) ? {test,team} : null;
}

export async function findPreview(db, id, playerId, {includeWorld=true,env}={}) {
  if (!uuid(id) || !positive(playerId)) return null;
  const entry = await previewTeam(db,id,includeWorld);
  if(!entry || !(entry.team.has(playerId)||env?.[LOCAL_PREVIEW_SEAT]?.(id,playerId)))return null;
  if(includeWorld && archived(entry.test.world))entry.test.world=await loadWorld(db,entry.test.world);
  return entry.test;
}

export async function previewMap(db, id, playerId, env) {
  const test = await findPreview(db,id,playerId,{env});
  if (!test) return missing();
  const gameId='preview:'+id;
  return reply({gameId,name:test.name,map:buildWorldToMap(test.world,{name:test.name,gameId})});
}

export async function stopPreview(db, id, playerId) {
  const result = await db.collection(previews).deleteOne({_id:playerId,id});
  return result.deletedCount ? reply({stopped:true}) : missing();
}

export async function internalPlace(request, env, useDatabase, readBody, preview) {
  let data;
  try {
    data = await readBody(request);
    const purpose = preview ? 'preview-room' : 'published-room';
    if (request.method !== 'POST' || !await verifyModerationRequest(env.MULTIPLAYER_SECRET,JSON.stringify(data),request.headers,purpose)) return reply({error:'Forbidden.'},403);
  } catch { return reply({error:'Forbidden.'},403); }
  const batch = preview && Array.isArray(data?.playerIds);
  const validPlayers = batch ? (data.playerIds.length<=20 && data.playerIds.every(positive)) : positive(data?.playerId);
  if (!data || (preview ? !uuid(data.id)||!validPlayers : !positive(data.placeId)||!positive(data.revision))) return reply({error:'Invalid game version.'},400);
  return useDatabase(env,async db=>{
    if (batch) {
      const entry = await previewTeam(db,data.id,false);
      if (!entry) return missing();
      return reply({gameId:'preview:'+data.id,allowed:data.playerIds.filter(id=>entry.team.has(id)||env?.[LOCAL_PREVIEW_SEAT]?.(data.id,id)),expiresAt:entry.test.expiresAt});
    }
    if (preview) {
      const test = await findPreview(db,data.id,data.playerId,{includeWorld:data.checkOnly !== true,env});
      if (!test) return missing();
      return reply({gameId:'preview:'+test.id,name:test.name,expiresAt:test.expiresAt,...(test.world?{world:test.world}:{})});
    }
    const head = await db.collection('publishedGames').findOne({placeId:data.placeId});
    const game = await readVersion(db,head,data.revision);
    if (!game) return missing();
    return reply({gameId:placeGameId(game),name:game.name,revision:game.revision||1,world:game.world});
  });
}
