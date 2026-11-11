import {Buffer} from 'node:buffer';
import {ObjectId} from 'mongodb';
import {AssetError} from './asset-media.js';
import {boundedBody, consumeAttempt, prepareAssetRegistry} from './asset-registry.js';
import {cleanClassicScene} from './classic-scene.js';
import {PlaceAssetError, preparePlaceMedia} from './classic-media.js';
import {activeBan, bannedResponse} from './moderation.js';
import {agreementRestriction, restrictionResponse} from './community-policy.js';
import {ensureDatabaseSetup} from './database-setup.js';

const limit = 2 * 1024 * 1024;
const validId = /^[a-f0-9]{24}$/;
const reply = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

function cleanModel(scene) {
  const items = scene?.objects, root = items?.[0];
  if (!Array.isArray(items) || !items.length || items.length > 2000)
    throw new AssetError('Share one Model containing up to 2,000 objects.');
  if (root?.class !== 'Model' || root.parent !== null)
    throw new AssetError('The selection must have one Model at its root.');
  const workspace = 'EpikToolboxWorkspace';
  if (items.some((item, i) => !item || item.id === workspace || item.parent === workspace ||
      (i > 0 && item.parent === null) || (Array.isArray(item.properties) &&
      item.properties.some(p => Array.isArray(p) && p[0] === 'Ref' && p[2] === workspace))))
    throw new AssetError('All objects and references must be inside the selected model.');
  const objects = [{class:'Workspace', id:workspace, parent:null, properties:[]}, {...root, parent:workspace}, ...items.slice(1)];
  try {
    const clean = cleanClassicScene({...scene, objects});
    return {...clean, objects:[{...clean.objects[1], parent:null}, ...clean.objects.slice(2)]};
  } catch (error) {
    throw new AssetError(error.message);
  }
}

function summary({_id, name, creator, objects, scripts}) {
  return {id:_id, name, creator, objects, scripts};
}

async function share(request, db, actor) {
  await prepareAssetRegistry(db);
  const limited = await consumeAttempt(db, actor.playerId);
  if (limited) return limited;
  const bytes = await boundedBody(request, limit, 'A shared model must fit within 2 MiB.');
  let input;
  try {input = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));}
  catch {throw new AssetError('The model must contain valid UTF-8 JSON.');}
  const name = typeof input?.name === 'string' && input.name.trim();
  if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name))
    throw new AssetError('Enter a model name of 1 to 80 characters.');
  const scene = cleanModel(input.scene);
  const models = db.collection('toolboxModels');
  await ensureDatabaseSetup(db, 'studio-toolbox-v1', () => models.createIndex({owner:1, name:1, digest:1}, {unique:true}));
  const session = db.client.startSession();
  try {
    return await session.withTransaction(async () => {
      const prepared = (await preparePlaceMedia(db, {classicPlace:scene}, actor, null, session)).classicPlace;
      const content = Buffer.from(JSON.stringify(prepared));
      const digest = Buffer.from(await crypto.subtle.digest('SHA-256', content)).toString('hex');
      const identity = {owner:actor.playerId, name, digest};
      const old = await models.findOne(identity, {session});
      if (old) return reply(summary(old));
      const usage = await db.collection('toolboxUsage').findOneAndUpdate({_id:actor.playerId},
        {$inc:{count:1, bytes:content.length}}, {session, upsert:true, returnDocument:'after'});
      if (usage.count > 256 || usage.bytes > 100 * 1024 * 1024)
        throw new AssetError('This account has reached its Toolbox allowance of 256 models or 100 MiB.', 409);
      const record = {_id:new ObjectId().toHexString(), ...identity, creator:actor.username, scene:prepared,
        objects:prepared.objects.length, scripts:prepared.objects.filter(o => o.class === 'Script' || o.class === 'LocalScript').length};
      await models.insertOne(record, {session});
      return reply(summary(record), 201);
    });
  } finally {
    await session.endSession();
  }
}

export async function handleToolboxModels(request, env, getUser, useDatabase) {
  const url = new URL(request.url);
  const route = /^\/api\/toolbox\/models(?:\/([a-f0-9]{24}))?\/?$/.exec(url.pathname);
  if (!route) return reply({error:'Shared model not found.'}, 404);
  try {
    if (request.method === 'POST' && !route[1]) {
      if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site')
        throw new AssetError('Share models from Epikblox Studio.', 403);
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        throw new AssetError('Expected a JSON model.', 415);
      const actor = await getUser(request, env);
      if (!Number.isSafeInteger(actor?.playerId) || actor.playerId < 1 || typeof actor.username !== 'string' || !actor.username)
        throw new AssetError('Sign in to Epikblox to share a model.', 401);
      if (activeBan(actor)) return bannedResponse(actor);
      const restriction = agreementRestriction(actor);
      if (restriction) return restrictionResponse(restriction);
      return await useDatabase(env, db => share(request, db, actor));
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return reply({error:'Unsupported Toolbox method.'}, 405);
    const result = await useDatabase(env, async db => {
      const models = db.collection('toolboxModels');
      if (route[1]) {
        const record = await models.findOne({_id:route[1]});
        return record ? reply({...summary(record), scene:record.scene}) : reply({error:'Shared model not found.'}, 404);
      }
      const before = url.searchParams.get('before');
      if (before !== null && !validId.test(before)) throw new AssetError('Invalid Toolbox page.');
      const docs = await models.find(before ? {_id:{$lt:before}} : {},
        {projection:{_id:1, name:1, creator:1, objects:1, scripts:1}}).sort({_id:-1}).limit(21).toArray();
      return reply({models:docs.slice(0,20).map(summary), next:docs.length > 20 ? docs[19]._id : null});
    });
    return request.method === 'HEAD' ? new Response(null, {status:result.status, headers:result.headers}) : result;
  } catch (error) {
    if (error instanceof AssetError || error instanceof PlaceAssetError)
      return reply({error:error.message}, error.status || 400);
    throw error;
  }
}
