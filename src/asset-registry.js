import { Buffer } from 'node:buffer';
import { AssetError, inspectAssetFile, MAX_FILE_BYTES } from './asset-media.js';
import { assetRendition } from './asset-renditions.js';
import { activeBan, bannedResponse } from './moderation.js';
import { agreementRestriction, restrictionResponse } from './community-policy.js';
import { ensureDatabaseSetup } from './database-setup.js';

const uploadBodyLimit = MAX_FILE_BYTES + 16384;
const types = ['image', 'sound', 'mesh'];
const readable = {$in: ['public', 'unlisted']};
const fields = ['type', 'mediaType', 'name', 'creator', 'creatorId', 'size', 'sha256',
  'width', 'height', 'duration', 'channels', 'sampleRate', 'bitsPerSample', 'triangles'];

function publicAsset(doc) {
  if (!doc) return null;
  const asset = {id: doc._id, uri: 'epikbloxassetid://' + doc._id, createdAt: doc.createdAt.toISOString()};
  for (const key of fields) if (doc[key] !== undefined) asset[key] = doc[key];
  return asset;
}

function numericId(value) {
  if (!/^[1-9]\d{0,15}$/.test(String(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export async function prepareAssetRegistry(db) {
  await ensureDatabaseSetup(db, 'public-media-assets-v1', async () => {
    const assets = db.collection('mediaAssets');
    await assets.createIndex({visibility: 1, _id: -1});
    await assets.createIndex({visibility: 1, type: 1, _id: -1});
    await assets.createIndex({creatorId: 1, sha256: 1, visibility: 1, name: 1}, {unique: true});
    await db.collection('mediaAssetUploadAttempts').createIndex({expiresAt: 1}, {expireAfterSeconds: 0});
    await db.collection('counters').updateOne({_id: 'mediaAssetId'}, {$setOnInsert: {value: 0}}, {upsert: true});
  });
}

export async function loadAssetMetadata(db, id, {session} = {}) {
  const key = numericId(id);
  return key ? publicAsset(await db.collection('mediaAssets').findOne({_id: key, visibility: readable}, {session})) : null;
}

export async function loadAssetMetadataBatch(db, ids, {session} = {}) {
  const keys = [...new Set(ids)].map(numericId).filter(Boolean);
  if (!keys.length) return [];
  const docs = await db.collection('mediaAssets').find({_id: {$in: keys}, visibility: readable}, {session}).toArray();
  return docs.map(publicAsset);
}

export async function loadOwnedAssetByDigest(db, actor, sha256, {session} = {}) {
  if (!numericId(actor?.playerId) || !/^[a-f0-9]{64}$/.test(sha256)) return null;
  const doc = await db.collection('mediaAssets').findOne(
    {creatorId: actor.playerId, sha256, type: 'image', visibility: readable}, {session, sort: {_id: 1}}
  );
  return publicAsset(doc);
}

function requireOwner(actor) {
  if (!numericId(actor?.playerId) || typeof actor.username !== 'string' || !actor.username)
    throw new AssetError('A signed-in Epikblox account is required to upload.', 401);
}

async function saveAsset(db, actor, name, bytes, info, visibility, existingSession) {
  requireOwner(actor);
  const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
  await prepareAssetRegistry(db);
  const write = async session => {
    const assets = db.collection('mediaAssets');
    const identity = {creatorId: actor.playerId, sha256, visibility, name};
    const previous = visibility === 'unlisted'
      ? await loadOwnedAssetByDigest(db, actor, sha256, {session})
      : publicAsset(await assets.findOne(identity, {session}));
    if (previous) return previous;
    const counter = await db.collection('counters').findOneAndUpdate(
      {_id: 'mediaAssetId'}, {$inc: {value: 1}}, {session, returnDocument: 'after'}
    );
    if (!numericId(counter?.value)) throw new Error('Asset ID allocation failed.');
    if (visibility === 'public') {
      const usage = await db.collection('mediaAssetUsage').findOneAndUpdate(
        {_id: actor.playerId}, {$inc: {bytes: bytes.length, count: 1}}, {session, upsert: true, returnDocument: 'after'}
      );
      if (usage.bytes > 200 * 1024 * 1024 || usage.count > 1000)
        throw new AssetError('This account has reached its upload allowance of 1,000 assets or 200 MiB.', 409);
    }
    await db.collection('mediaAssetFiles').updateOne(
      {_id: sha256}, {$setOnInsert: {bytes}}, {session, upsert: true}
    );
    const doc = {_id: counter.value, ...info, ...identity, creator: actor.username, createdAt: new Date()};
    await assets.insertOne(doc, {session});
    return publicAsset(doc);
  };
  if (existingSession) return write(existingSession);
  const session = db.client.startSession();
  try {
    return await session.withTransaction(() => write(session), {
      readConcern: {level: 'snapshot'}, writeConcern: {w: 'majority'}, maxCommitTimeMS: 10000
    });
  } finally {
    await session.endSession();
  }
}

export async function importLegacyPng(db, actor, base64, {session} = {}) {
  if (typeof base64 !== 'string' || !base64.length || base64.length > 4 * Math.ceil(524288 / 3) ||
      base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64))
    throw new AssetError('Invalid classic PNG encoding.');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) throw new AssetError('Invalid classic PNG encoding.');
  const info = await inspectAssetFile(bytes, 'image.png');
  return saveAsset(db, actor, 'Classic place image', bytes, info, 'unlisted', session);
}

function json(value, status = 200, headers = {}) {
  return Response.json(value, {status, headers: {'Cache-Control': 'no-store', ...headers}});
}

export async function consumeAttempt(db, actorId) {
  const hour = 3600000;
  const now = Date.now();
  const reset = (Math.floor(now / hour) + 1) * hour;
  const key = String(actorId) + ':' + reset;
  const attempts = db.collection('mediaAssetUploadAttempts');
  const update = {$inc: {count: 1}, $setOnInsert: {expiresAt: new Date(reset)}};
  let doc;
  try {
    doc = await attempts.findOneAndUpdate({_id: key}, update, {upsert: true, returnDocument: 'after'});
  } catch (error) {
    if (error.code !== 11000) throw error;
    doc = await attempts.findOneAndUpdate({_id: key}, update, {returnDocument: 'after'});
  }
  if (doc.count > 30) return json({error: 'Upload limit reached. Try again after this hour.'}, 429,
    {'Retry-After': String(Math.ceil((reset - now) / 1000))});
  return null;
}

export async function boundedBody(request, limit = uploadBodyLimit, tooLarge = 'The asset upload exceeds 5 MiB.') {
  if (Number(request.headers.get('content-length')) > limit)
    throw new AssetError(tooLarge, 413);
  const reader = request.body?.getReader();
  if (!reader) throw new AssetError('Choose a file to upload.');
  let bytes = Buffer.alloc(0);
  let total = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      const next = total + value.byteLength;
      if (next > limit) {
        await reader.cancel().catch(() => {});
        throw new AssetError(tooLarge, 413);
      }
      if (next > bytes.length) {
        const grown = Buffer.allocUnsafe(Math.min(limit, Math.max(65536, next, bytes.length * 2)));
        bytes.copy(grown, 0, 0, total);
        bytes = grown;
      }
      bytes.set(value, total);
      total = next;
    }
  } finally {
    reader.releaseLock();
  }
  return bytes.subarray(0, total);
}

async function readUpload(request) {
  const contentType = request.headers.get('Content-Type') || '';
  const header = /^multipart\/form-data\s*;\s*boundary=(?:"([^"]{1,70})"|([^;\s]{1,70}))\s*$/i.exec(contentType);
  const boundary = header?.[1] || header?.[2] || '';
  if (!/^[a-zA-Z0-9'()+_,./:=?-]{1,70}$/.test(boundary))
    throw new AssetError('Send the asset name and file as multipart form data.', 415);
  const body = await boundedBody(request);
  const marker = Buffer.from('--' + boundary);
  if (!body.subarray(0, marker.length).equals(marker)) throw new AssetError('Malformed upload form.');
  const delimiter = Buffer.from('\r\n--' + boundary);
  let offset = marker.length;
  let parts = 0;
  while (body[offset] === 13 && body[offset + 1] === 10) {
    if (++parts > 2) throw new AssetError('Submit one name and one file.');
    const headersEnd = body.indexOf('\r\n\r\n', offset + 2);
    if (headersEnd < 0 || headersEnd - offset > 4096) throw new AssetError('Malformed upload headers.');
    const next = body.indexOf(delimiter, headersEnd + 4);
    if (next < 0) throw new AssetError('Incomplete upload form.');
    offset = next + delimiter.length;
  }
  if (parts !== 2 || body[offset] !== 45 || body[offset + 1] !== 45 ||
      !(body.length === offset + 2 || (body.length === offset + 4 && body[offset + 2] === 13 && body[offset + 3] === 10)))
    throw new AssetError('Submit one name and one file.');
  let form;
  try { form = await new Response(body, {headers: {'Content-Type': contentType}}).formData(); }
  catch { throw new AssetError('Malformed upload form.'); }
  const name = form.get('name'), file = form.get('file');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\x00-\x1f\x7f]/.test(name))
    throw new AssetError('Give the asset a name between 1 and 80 characters.');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function')
    throw new AssetError('Choose one file to upload.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const info = await inspectAssetFile(bytes, file.name, file.type);
  return {name: name.trim(), bytes, info};
}

async function listAssets(db, url) {
  const type = url.searchParams.get('type');
  const before = url.searchParams.get('before');
  const limit = numericId(url.searchParams.get('limit') ?? 24);
  if (!limit || limit > 50 || (type !== null && !types.includes(type)) || (before !== null && !numericId(before)))
    throw new AssetError('Use an image, sound or mesh type, a positive page cursor, and a limit from 1 to 50.');
  const query = {visibility: 'public'};
  if (type) query.type = type;
  if (before) query._id = {$lt: Number(before)};
  const docs = await db.collection('mediaAssets').find(query).sort({_id: -1}).limit(limit + 1).toArray();
  const assets = docs.slice(0, limit).map(publicAsset);
  return json({assets, nextBefore: docs.length > limit ? assets.at(-1).id : null});
}

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || !(match[1] || match[2])) return null;
  const first = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const last = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return Number.isSafeInteger(first) && Number.isSafeInteger(last) && first <= last && first < size ? [first, last] : null;
}

async function rendition(db, asset, preview) {
  const id = 'v1:' + (preview ? 'preview:' : 'runtime:') + asset.sha256;
  const files = db.collection('mediaAssetRenditions');
  const saved = await files.findOne({_id:id});
  if (saved) return saved;
  const original = await db.collection('mediaAssetFiles').findOne({_id:asset.sha256});
  if (!original) throw new AssetError('Asset content is temporarily unavailable.',503);
  const source = original.bytes instanceof Uint8Array ? original.bytes : original.bytes.value();
  if (source.length !== asset.size || Buffer.from(await crypto.subtle.digest('SHA-256',source)).toString('hex')!==asset.sha256)
    throw new AssetError('Stored asset content failed verification.',503);
  const bytes = await assetRendition(Buffer.from(source.buffer,source.byteOffset,source.byteLength),asset,preview);
  const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  if (sha256===asset.sha256 || !bytes.length || bytes.length>MAX_FILE_BYTES)
    throw new AssetError('The asset could not be prepared for playback.',503);
  const data = {bytes,sha256};
  await files.updateOne({_id:id},{$setOnInsert:data},{upsert:true});
  return data;
}

async function serveFile(request, db, asset, preview) {
  const file = await rendition(db,asset,preview);
  const bytes = file.bytes instanceof Uint8Array ? file.bytes : file.bytes.value();
  const tag = '"' + file.sha256 + '"';
  const headers = {'Content-Type': asset.mediaType, ETag: tag, 'X-Content-SHA256': file.sha256,
    'Cache-Control': 'private, no-store', 'Vary':'User-Agent, Sec-Fetch-Dest', 'Accept-Ranges': 'bytes',
    'Content-Disposition':'inline', 'Cross-Origin-Resource-Policy':'same-origin',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox"};
  const tags = (request.headers.get('if-none-match') || '').split(',').map(value => value.trim().replace(/^W\//, ''));
  if (tags.includes('*') || tags.includes(tag)) return new Response(null, {status: 304, headers});
  let status = 200, start = 0, end = bytes.length - 1;
  const range = request.headers.get('range'), ifRange = request.headers.get('if-range');
  if (range && (!ifRange || ifRange === tag)) {
    const selected = parseRange(range, bytes.length);
    if (!selected) return new Response(null, {status: 416, headers: {...headers, 'Content-Range': 'bytes */' + bytes.length}});
    [start, end] = selected;
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + bytes.length;
    status = 206;
  }
  headers['Content-Length'] = String(end - start + 1);
  if (request.method === 'HEAD') return new Response(null, {status, headers});
  return new Response(bytes.subarray(start, end + 1), {status, headers});
}

export async function handleAssets(request, env, getUser, useDatabase) {
  const url = new URL(request.url);
  const path = /^\/api\/assets(?:\/([1-9]\d{0,15})(\/(?:content|preview))?)?\/?$/.exec(url.pathname);
  if (!path || (path[1] && !numericId(path[1]))) return json({error: 'Asset not found.'}, 404);
  try {
    if (request.method === 'POST' && !path[1]) {
      if (request.headers.get('origin') !== url.origin ||
          request.headers.get('sec-fetch-site') === 'cross-site') throw new AssetError('Upload from the Epikblox website.', 403);
      const actor = await getUser(request, env);
      requireOwner(actor);
      if (activeBan(actor)) return bannedResponse(actor);
      const restriction = agreementRestriction(actor);
      if (restriction) return restrictionResponse(restriction);
      return await useDatabase(env, async db => {
        await prepareAssetRegistry(db);
        const limited = await consumeAttempt(db, actor.playerId);
        if (limited) return limited;
        const {name, bytes, info} = await readUpload(request);
        const asset = await saveAsset(db, actor, name, bytes, info, 'public');
        return json({asset}, 201, {Location: '/api/assets/' + asset.id});
      });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json({error: 'Unsupported asset request method.'}, 405, {Allow: path[1] ? 'GET, HEAD' : 'GET, HEAD, POST'});
    const dest = request.headers.get('sec-fetch-dest');
    const native = request.headers.get('user-agent')==='Epikblox Assets' && !dest;
    if (path[2]==='/content' && !native)
      return json({error:'Asset downloads are disabled. Use the asset ID in Studio.'},403,{'Vary':'User-Agent, Sec-Fetch-Dest'});
    if (path[2]==='/preview' && (dest==='document' || dest==='iframe' || request.headers.get('sec-fetch-site')==='cross-site'))
      return json({error:'Open the asset page to view its preview.'},403);
    return await useDatabase(env, async db => {
      let response;
      if (!path[1]) {
        response = await listAssets(db, url);
      } else {
        const asset = await loadAssetMetadata(db, path[1]);
        if (!asset) return json({error: 'Asset not found.'}, 404);
        if (path[2]==='/preview' && asset.type==='mesh') return json({error:'No media preview is available for this mesh.'},404);
        if (path[2]) return serveFile(request,db,asset,path[2]==='/preview');
        response = json({asset});
      }
      return request.method === 'HEAD' ? new Response(null, {status: response.status, headers: response.headers}) : response;
    });
  } catch (error) {
    if (error instanceof AssetError) return json({error: error.message}, error.status);
    console.error('Asset registry request failed', error.name, error.code || '');
    return json({error: 'The asset library is temporarily unavailable. Please retry.'}, 503, {'Retry-After': '5'});
  }
}
