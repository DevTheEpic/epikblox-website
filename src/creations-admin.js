import {permissionsFor} from './moderation.js';
import {audioResponse, decode} from './create.js';

const reply = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
const KINDS = ['song', 'accessory', 'tshirt', 'shirt', 'pants', 'package'];
const FILE_KINDS = ['song', 'tshirt', 'shirt', 'pants'];
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const LIMIT = 100;
const table = (db, kind) => db.collection(kind === 'song' ? 'songs' : 'creations');
const filterFor = (kind, id) => kind === 'song' ? {_id: id} : {_id: id, kind};
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const row = item => {
  const kind = item.kind || 'song';
  return {
    id: item._id,
    kind,
    name: kind === 'song' ? item.title : item.name,
    artist: item.artist || '',
    creator: item.ownerName || 'Unknown',
    createdAt: item.createdAt,
    size: item.size || 0,
    removed: Boolean(item.removed),
    reason: item.removedReason || ''
  };
};

export async function handleAdminCreations(request, env, getSignedInUser, useDatabase) {
  const user = await getSignedInUser(request, env);
  if (!permissionsFor(user).includes('creations')) return reply({error: 'Not found'}, 404);
  const url = new URL(request.url);

  if (url.pathname === '/api/admin/creations/file') {
    if (request.method !== 'GET') return reply({error: 'Use GET.'}, 405);
    const id = url.searchParams.get('id'), kind = url.searchParams.get('kind');
    if (!ID.test(id || '') || !FILE_KINDS.includes(kind)) return reply({error: 'Invalid item.'}, 400);
    return useDatabase(env, async db => {
      const item = await table(db, kind).findOne(filterFor(kind, id), {projection: {data: 1, type: 1}});
      if (!item) return reply({error: 'Not found.'}, 404);
      const bytes = decode(item.data);
      if (kind === 'song') return audioResponse(request, bytes, 'private, no-store');
      return new Response(bytes, {headers: {'Content-Type': item.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox"}});
    });
  }

  if (url.pathname !== '/api/admin/creations') return reply({error: 'Not found'}, 404);

  if (request.method === 'GET') {
    const kind = url.searchParams.get('kind') || '';
    const state = url.searchParams.get('state') || '';
    const q = (url.searchParams.get('q') || '').trim().slice(0, 50);
    if (kind && !KINDS.includes(kind)) return reply({error: 'Invalid type.'}, 400);
    if (!['', 'removed', 'visible'].includes(state)) return reply({error: 'Invalid filter.'}, 400);
    const pattern = q ? new RegExp(escapeRegex(q), 'i') : null;
    return useDatabase(env, async db => {
      const wanted = kind ? [kind] : KINDS;
      const found = [];
      for (const group of [['song'], ['accessory', 'tshirt', 'shirt', 'pants', 'package']]) {
        const kinds = group.filter(k => wanted.includes(k));
        if (!kinds.length) continue;
        const isSong = group[0] === 'song';
        const filter = isSong ? {} : {kind: {$in: kinds}};
        if (pattern) filter.$or = [{[isSong ? 'title' : 'name']: {$regex: pattern}}, {ownerName: {$regex: pattern}}];
        if (state === 'removed') filter.removed = true;
        if (state === 'visible') filter.removed = {$ne: true};
        const items = await table(db, group[0]).find(filter, {projection: {data: 0}}).sort({createdAt: -1}).limit(LIMIT).toArray();
        found.push(...items.map(row));
      }
      found.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return reply({items: found.slice(0, LIMIT)});
    });
  }

  if (request.method !== 'POST') return reply({error: 'Use GET or POST.'}, 405);
  if (request.headers.get('Origin') !== url.origin) return reply({error: 'Invalid origin.'}, 403);

  let input;
  try {
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') throw Error();
    const text = await request.text();
    if (text.length > 2048) throw Error();
    input = JSON.parse(text);
  } catch {
    return reply({error: 'Invalid request.'}, 400);
  }

  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (!['remove', 'restore', 'delete'].includes(input?.action) || !KINDS.includes(input?.kind) || !ID.test(input?.id || '')) return reply({error: 'Invalid action.'}, 400);
  if (input.action === 'remove' && (!reason || reason.length > 160)) return reply({error: 'Enter a reason of up to 160 characters.'}, 400);

  return useDatabase(env, async db => {
    const items = table(db, input.kind), filter = filterFor(input.kind, input.id);
    const item = await items.findOne(filter, {projection: {data: 0}});
    if (!item) return reply({error: 'Not found.'}, 404);
    const now = new Date();
    if (input.action === 'remove') await items.updateOne(filter, {$set: {removed: true, removedReason: reason, removedBy: user.playerId, removedAt: now}});
    if (input.action === 'restore') await items.updateOne(filter, {$unset: {removed: '', removedReason: '', removedBy: '', removedAt: ''}});
    if (input.action === 'delete') await items.deleteOne(filter);
    const verbs = {remove: 'Removed', restore: 'Restored', delete: 'Deleted'};
    await db.collection('moderation_log').insertOne({
      actorId: user._id,
      actorName: user.username,
      targetName: item.ownerName || 'Unknown',
      action: 'creation',
      reason: `${verbs[input.action]} ${input.kind}: ${row(item).name}`,
      ...(input.action === 'remove' ? {note: reason} : {}),
      createdAt: now
    });
    return reply({ok: true});
  });
}
