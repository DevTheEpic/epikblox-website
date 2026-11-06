import {ensureExperimentalPackages} from './experimental-packages87.js';
import {canUploadPackages} from './package-access.js';
import {inspectPackageFile} from '../epikblox-blank/public/package-file.js';
import {activeBan} from './moderation.js';
import {canCreate} from '../epikblox-blank/public/creators.js';
import {CREATION_KINDS, CLOTHING_KINDS, ATTACH_MODES} from '../epikblox-blank/public/creations.js';
import {cleanAccessoryFit} from '../epikblox-blank/public/accessory-fit.js';
import {inspectAccessoryFile} from '../epikblox-blank/public/accessory-file.js';
import {SONG_MAX_BYTES, SONG_TEXT, inspectSongFile} from '../epikblox-blank/public/songs.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {faceSlug, faceImageType, encodeFace, RESERVED_FACES, FACE_MAX_BYTES, MAX_FACES} from './face-files.js';

const IMAGE = {max: 512 * 1024, types: ['image/png']};
const KINDS = {
  package: {max: 2*1024*1024, types: ['model/gltf-binary','application/octet-stream'], label: 'Character Packages'},
  accessory: {max: 2 * 1024 * 1024, types: ['model/gltf-binary', 'application/octet-stream'], label: 'Accessories'},
  tshirt: {...IMAGE, label: 'T-Shirts'},
  shirt: {...IMAGE, label: 'Shirts'},
  pants: {...IMAGE, label: 'Pants'}
};
const FACE = {max: FACE_MAX_BYTES, types: ['image/png', 'image/webp']};
const KIND_ERROR = 'Choose Accessories, T-Shirts, Shirts, Pants, Character Packages or Faces.';
const TEMPLATE_KINDS = new Set(['shirt', 'pants']);
const TEMPLATE_WIDTH = 585;
const TEMPLATE_HEIGHT = 559;
const MAX_ITEMS = 60;
const MAX_SIDE = 1024;
const MAX_SONGS_PER_USER = 20;
const MAX_SONGS = 300;
const PAGE_FILES = new Set(['/create/', '/create/index.html', '/create/create.css', '/create/create.js']);
const headers = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow'};
const reply = (data, status = 200) => Response.json(data, {status, headers});
const denied = () => new Response('Not found', {status: 404, headers});

// These lists sort by createdAt and each record carries its file in `data`, so without an
// index MongoDB sorts whole documents in memory and hits the 32 MB limit (a few MP3s are enough).
// With these indexes the sort is served by the index; allowDiskUse is only a safety net.
const SORT_OPTIONS = {allowDiskUse: true};
const ensureCreateIndexes = async db => {
  try {
    await ensureDatabaseSetup(db, 'create-sort-indexes-v1', () => Promise.all([
      db.collection('songs').createIndex({ownerId: 1, createdAt: -1}, {name: 'songs_owner_recent'}),
      db.collection('faces').createIndex({ownerId: 1, createdAt: -1}, {name: 'faces_owner_recent'}),
      db.collection('creations').createIndex({ownerId: 1, kind: 1, createdAt: -1}, {name: 'creations_owner_kind_recent'}),
      db.collection('creations').createIndex({kind: 1, createdAt: -1}, {name: 'creations_kind_recent'})
    ]));
  } catch {}
};

const encode = bytes => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
export const decode = text => typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(text):Uint8Array.from(atob(text), c => c.charCodeAt(0));
const publicItem = item => ({
  id: item._id,
  name: item.name,
  kind: item.kind,
  createdAt: item.createdAt,
  ...(item.kind === 'accessory' ? {attach: ATTACH_MODES.includes(item.attach) ? item.attach : 'body',...(item.fit?{fit:cleanAccessoryFit(item.fit)}:{})} : {}),
  ...(item.updatedAt?{updatedAt:item.updatedAt}:{}),
  ...(item.removed?{removed:true}:{})
});
const newestFirst = (x, y) => new Date(y.createdAt) - new Date(x.createdAt);
const songDb = async (env, useDatabase, run) => {
  try {
    return await useDatabase(env, run);
  } catch (error) {
    return reply({error: 'Songs error: ' + String(error?.message || error).slice(0, 200)}, 500);
  }
};
const publicSong = song => ({
  id: song._id,
  name: song.title,
  artist: song.artist || '',
  kind: 'song',
  createdAt: song.createdAt,
  size: song.size,
  ...(song.removed ? {removed: true} : {})
});

export function audioResponse(request, bytes, cache = 'public, max-age=60') {
  const total = bytes.length;
  const base = {'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff'};
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start >= total || start > end) return new Response(null, {status: 416, headers: {...base, 'Content-Range': 'bytes */' + total}});
    const part = bytes.subarray(start, end + 1);
    return new Response(request.method === 'HEAD' ? null : part, {status: 206, headers: {...base, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(part.length)}});
  }
  return new Response(request.method === 'HEAD' ? null : bytes, {headers: {...base, 'Content-Length': String(total)}});
}

export function checkFile(kind, bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 'package') {try{inspectPackageFile(bytes);return null;}catch(error){return error.message;}}
  if (kind === 'accessory') {
    try{inspectAccessoryFile(bytes);return null;}catch(error){return error.message;}
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || !png.every((v, i) => bytes[i] === v)) return 'Upload a PNG image.';
  const w = view.getUint32(16), h = view.getUint32(20);
  if (TEMPLATE_KINDS.has(kind) && (w !== TEMPLATE_WIDTH || h !== TEMPLATE_HEIGHT)) return `Shirts and pants must use the ${TEMPLATE_WIDTH} by ${TEMPLATE_HEIGHT} template.`;
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) return `The image must be ${MAX_SIDE} by ${MAX_SIDE} pixels or smaller.`;
  return null;
}

export async function handleCreate(request, env, getUser, useDatabase) {
  const url = new URL(request.url), path = url.pathname.replace(/\/+/g, '/'), method = request.method;
  const user = await getUser(request, env);
  const packageRequest=path==='/api/create/items'&&url.searchParams.get('kind')==='package';
  if (!user || activeBan(user) || (packageRequest?!canUploadPackages(user):!canCreate(user.username))) return denied();

  if (path.startsWith('/create')) {
    if (!['GET', 'HEAD'].includes(method)) return reply({error: 'Method not allowed.'}, 405);
    const file = path === '/create' ? '/create/' : path;
    if (!PAGE_FILES.has(file)) return denied();
    const page = await env.ASSETS.fetch(new Request(new URL(file, url), request));
    const h = new Headers(page.headers);
    for (const [k, v] of Object.entries(headers)) h.set(k, v);
    return new Response(method === 'HEAD' ? null : page.body, {status: page.status, headers: h});
  }

  const file = /^\/api\/create\/items\/([a-f0-9-]{36})\/file$/.exec(path);
  const one = /^\/api\/create\/items\/([a-f0-9-]{36})$/.exec(path);

  if (file && method === 'GET') {
    return useDatabase(env, async db => {
      const item = await db.collection('creations').findOne({_id: file[1], ownerId: user._id}, {projection: {data: 1, type: 1}});
      if (!item) return reply({error: 'Not found.'}, 404);
      return new Response(decode(item.data), {headers: {...headers, 'Content-Type': item.type}});
    });
  }

  if (method !== 'GET' && method !== 'HEAD') {
    if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') return reply({error: 'Forbidden.'}, 403);
  }

  const faceOne = /^\/api\/create\/faces\/([a-z0-9-]{1,32})$/.exec(path);

  if (faceOne && method === 'DELETE') {
    return useDatabase(env, async db => {
      const result = await db.collection('faces').deleteOne({_id: faceOne[1], ownerId: user._id});
      return result.deletedCount ? reply({deleted: true}) : reply({error: 'Not found.'}, 404);
    });
  }

  if (path === '/api/create/items' && method === 'GET' && url.searchParams.get('kind') === 'face') {
    return useDatabase(env, async db => {
      await ensureCreateIndexes(db);
      const faces = await db.collection('faces').find({ownerId: user._id}, {projection: {data: 0}, ...SORT_OPTIONS}).sort({createdAt: -1}).limit(MAX_ITEMS).toArray();
      return reply({items: faces.map(face => ({id: face._id, name: face.name, kind: 'face', createdAt: face.createdAt, totalSales: 0, lastWeekSales: 0}))});
    });
  }

  if (path === '/api/create/items' && method === 'POST' && url.searchParams.get('kind') === 'face') {
    const name = (url.searchParams.get('name') || '').trim();
    const id = faceSlug(name);
    if (!/^[A-Za-z0-9 _-]{1,24}$/.test(name) || !id || RESERVED_FACES.has(id)) return reply({error: 'Use a name of 1 to 24 letters, numbers, spaces, dashes or underscores.'}, 400);
    const declared = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (!FACE.types.includes(declared)) return reply({error: 'Upload a PNG or WebP image.'}, 415);
    if (Number(request.headers.get('Content-Length') || 0) > FACE.max) return reply({error: 'The image must be 256 KB or smaller.'}, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > FACE.max) return reply({error: 'The image must be 256 KB or smaller.'}, 413);
    if (faceImageType(bytes) !== declared) return reply({error: 'The file is not a valid image of that type.'}, 400);
    return useDatabase(env, async db => {
      const faces = db.collection('faces');
      if (await faces.countDocuments({}) >= MAX_FACES) return reply({error: 'The face limit has been reached.'}, 409);
      const createdAt = new Date();
      try {
        await faces.insertOne({_id: id, name, type: declared, data: encodeFace(bytes), createdAt, createdBy: user.playerId, ownerId: user._id});
      } catch (error) {
        if (error?.code === 11000) return reply({error: 'A face with that name already exists.'}, 409);
        throw error;
      }
      return reply({saved: true, item: {id, name, kind: 'face', createdAt, totalSales: 0, lastWeekSales: 0}}, 201);
    });
  }

  const songOne = /^\/api\/create\/songs\/([a-f0-9-]{36})$/.exec(path);

  if (songOne && method === 'DELETE') {
    return songDb(env, useDatabase, async db => {
      const result = await db.collection('songs').deleteOne({_id: songOne[1], ownerId: user._id});
      return result.deletedCount ? reply({deleted: true}) : reply({error: 'Not found.'}, 404);
    });
  }

  if (path === '/api/create/items' && method === 'GET' && url.searchParams.get('kind') === 'song') {
    return songDb(env, useDatabase, async db => {
      await ensureCreateIndexes(db);
      const songs = (await db.collection('songs').find({ownerId: user._id}, {projection: {data: 0}}).toArray()).sort(newestFirst).slice(0, MAX_ITEMS);
      return reply({items: songs.map(publicSong)});
    });
  }

  if (path === '/api/create/items' && method === 'POST' && url.searchParams.get('kind') === 'song') {
    const title = (url.searchParams.get('name') || '').trim();
    const artist = (url.searchParams.get('artist') || '').trim();
    if (!title || title.length > 40 || !SONG_TEXT.test(title)) return reply({error: 'Enter a song name of 1 to 40 letters, numbers, spaces or basic punctuation.'}, 400);
    if (artist.length > 40 || !SONG_TEXT.test(artist)) return reply({error: 'The artist can use up to 40 letters, numbers, spaces or basic punctuation.'}, 400);
    const declared = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (!['audio/mpeg', 'audio/mp3'].includes(declared)) return reply({error: 'Upload an MP3 file.'}, 415);
    if (Number(request.headers.get('Content-Length') || 0) > SONG_MAX_BYTES) return reply({error: 'The song must be 10 MB or smaller.'}, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > SONG_MAX_BYTES) return reply({error: 'The song must be 10 MB or smaller.'}, 413);
    const problem = inspectSongFile(bytes);
    if (problem) return reply({error: problem}, 400);
    return songDb(env, useDatabase, async db => {
      const songs = db.collection('songs');
      if (await songs.countDocuments({ownerId: user._id}) >= MAX_SONGS_PER_USER) return reply({error: `You can keep up to ${MAX_SONGS_PER_USER} songs. Delete one first.`}, 409);
      if (await songs.countDocuments({}) >= MAX_SONGS) return reply({error: 'The song limit has been reached.'}, 409);
      const record = {_id: crypto.randomUUID(), ownerId: user._id, ownerName: user.username, title, artist, type: 'audio/mpeg', size: bytes.length, data: encode(bytes), createdAt: new Date()};
      await songs.insertOne(record);
      return reply({saved: true, item: publicSong(record)}, 201);
    });
  }

  if (path === '/api/create/items' && method === 'GET') {
    const kind = url.searchParams.get('kind');
    if (!KINDS[kind]) return reply({error: KIND_ERROR}, 400);
    return useDatabase(env, async db => {
      await ensureCreateIndexes(db);
      const items = await db.collection('creations').find({ownerId: user._id, kind}, {projection: {data: 0}, ...SORT_OPTIONS}).sort({createdAt: -1}).limit(MAX_ITEMS).toArray();
      return reply({items: items.map(i => ({...publicItem(i), totalSales: 0, lastWeekSales: 0}))});
    });
  }

  if (path === '/api/create/items' && method === 'POST') {
    const kind = url.searchParams.get('kind'), spec = KINDS[kind];
    if (!spec) return reply({error: KIND_ERROR}, 400);
    const name = (url.searchParams.get('name') || '').trim();
    if (!/^[A-Za-z0-9 _.'-]{1,50}$/.test(name)) return reply({error: 'Enter a name of 1 to 50 letters, numbers, spaces or . _ - \'.'}, 400);
    const attach = url.searchParams.get('attach') || 'body';
    if (kind === 'accessory' && !ATTACH_MODES.includes(attach)) return reply({error: 'Choose a body attachment.'}, 400);
    let fit;
    if(kind==='accessory'){try{fit=cleanAccessoryFit(url.searchParams.has('fit')?JSON.parse(url.searchParams.get('fit')):undefined);}catch{}if(!fit)return reply({error:'Invalid accessory fit.'},400);}
    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (!spec.types.includes(type)) return reply({error: ['accessory','package'].includes(kind) ? 'Upload a .glb model file.' : 'Upload a PNG image.'}, 415);
    if (Number(request.headers.get('Content-Length') || 0) > spec.max) return reply({error: `The file must be ${spec.max / 1024 / 1024 >= 1 ? spec.max / 1024 / 1024 + ' MB' : spec.max / 1024 + ' KB'} or smaller.`}, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > spec.max) return reply({error: 'The file is empty or too large.'}, 413);
    const problem = checkFile(kind, bytes);
    if (problem) return reply({error: problem}, 400);
    return useDatabase(env, async db => {
      const items = db.collection('creations');
      if (await items.countDocuments({ownerId: user._id}) >= MAX_ITEMS) return reply({error: `You can keep up to ${MAX_ITEMS} creations. Delete one first.`}, 409);
      const id = crypto.randomUUID(), createdAt = new Date();
      const record = {_id: id, ownerId: user._id, ownerName: user.username, kind, name, type: ['accessory','package'].includes(kind) ? 'model/gltf-binary' : 'image/png', size: bytes.length, data: encode(bytes), createdAt};
      if (kind === 'accessory') {record.attach=attach;record.fit=fit;}
      await items.insertOne(record);
      if(kind==='package')await db.collection('users').updateOne({_id:user._id},{$addToSet:{'data.ownedItems':id}});
      return reply({saved: true, item: {...publicItem(record), totalSales: 0, lastWeekSales: 0}}, 201);
    });
  }

  if (one && method === 'DELETE') {
    return useDatabase(env, async db => {
      const result = await db.collection('creations').deleteOne({_id: one[1], ownerId: user._id});
      return result.deletedCount ? reply({deleted: true}) : reply({error: 'Not found.'}, 404);
    });
  }

  if(one&&method==='PATCH'){
    if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'Expected JSON.'},415);
    if(Number(request.headers.get('Content-Length')||0)>4096)return reply({error:'Request too large.'},413);
    let body;try{const text=await request.text();if(text.length>4096)throw Error();body=JSON.parse(text);}catch{return reply({error:'Invalid settings.'},400);}
    const name=typeof body?.name==='string'?body.name.trim():'';
    const fit=cleanAccessoryFit(body?.fit);
    if(!/^[A-Za-z0-9 _.'-]{1,50}$/.test(name)||!ATTACH_MODES.includes(body?.attach)||!fit)return reply({error:'Check the name, attachment and fit values.'},400);
    return useDatabase(env,async db=>{
      const updatedAt=new Date(),items=db.collection('creations');
      const result=await items.updateOne({_id:one[1],ownerId:user._id,kind:'accessory'},{$set:{name,attach:body.attach,fit,updatedAt}});
      if(!result.matchedCount)return reply({error:'Not found.'},404);
      const item=await items.findOne({_id:one[1],ownerId:user._id},{projection:{data:0}});
      return reply({saved:true,item:{...publicItem(item),totalSales:0,lastWeekSales:0}});
    });
  }

  return denied();
}

export async function handleCreations(request, env, useDatabase) {
  await useDatabase(env,db=>ensureExperimentalPackages(db,env));
  const url = new URL(request.url), path = url.pathname;
  if (!['GET', 'HEAD'].includes(request.method)) return reply({error: 'Use GET.'}, 405);
  const single = /^\/api\/catalog\/creations\/([a-f0-9-]{36})(?:\/(image|model))?$/.exec(path);
  if (single) {
    const [, id, part] = single;
    const query = part === 'image' ? {_id: id, kind: {$in: CLOTHING_KINDS}, removed: {$ne: true}} : part === 'model' ? {_id: id, kind: {$in:['accessory','package']}, removed: {$ne: true}} : {_id: id, removed: {$ne: true}};
    return useDatabase(env, async db => {
      const item = await db.collection('creations').findOne(query, {projection: part ? {data: 1, type: 1} : {data: 0}});
      if (!item) return reply({error: 'Not found.'}, 404);
      if (!part) return Response.json(publicItem(item), {headers: {'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff'}});
      return new Response(request.method === 'HEAD' ? null : decode(item.data), {headers: {'Content-Type': item.type, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff'}});
    });
  }
  if (path !== '/api/catalog/creations') return reply({error: 'Not found.'}, 404);
  const kind = url.searchParams.get('kind');
  if (kind && !CREATION_KINDS.includes(kind)) return reply({error: KIND_ERROR}, 400);
  return useDatabase(env, async db => {
    await ensureCreateIndexes(db);
    const found = await db.collection('creations').find({kind: kind || {$in: CREATION_KINDS}, removed: {$ne: true}}, {projection: {data: 0}, ...SORT_OPTIONS}).sort({createdAt: -1}).limit(1000).toArray();
    const ids = [...new Set(found.map(item => item.ownerId))];
    const owners = ids.length ? await db.collection('users').find({_id: {$in: ids}}, {projection: {playerId: 1}}).toArray() : [];
    const playerIds = new Map(owners.map(owner => [String(owner._id), owner.playerId]));
    return reply({items: found.map(item => ({...publicItem(item), creator: {name: item.ownerName, id: playerIds.get(String(item.ownerId)) ?? null}}))});
  });
}

export async function handleSongs(request, env, useDatabase) {
  const url = new URL(request.url), path = url.pathname;
  if (!['GET', 'HEAD'].includes(request.method)) return reply({error: 'Use GET.'}, 405);
  const audio = /^\/api\/catalog\/songs\/([a-f0-9-]{36})\/audio$/.exec(path);
  if (audio) {
    return songDb(env, useDatabase, async db => {
      const song = await db.collection('songs').findOne({_id: audio[1], removed: {$ne: true}}, {projection: {data: 1}});
      if (!song) return reply({error: 'Not found.'}, 404);
      return audioResponse(request, decode(song.data));
    });
  }
  if (path !== '/api/catalog/songs') return reply({error: 'Not found.'}, 404);
  return songDb(env, useDatabase, async db => {
    await ensureCreateIndexes(db);
    const found = (await db.collection('songs').find({removed: {$ne: true}}, {projection: {data: 0}}).toArray()).sort(newestFirst).slice(0, MAX_SONGS);
    return Response.json({songs: found.map(song => ({...publicSong(song), title: song.title, creator: {name: song.ownerName}}))}, {headers: {'Cache-Control': 'public, max-age=30', 'X-Content-Type-Options': 'nosniff'}});
  });
}
