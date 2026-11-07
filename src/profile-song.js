import {activeBan} from './moderation.js';
import {isUserSongId, songAudioUrl} from '../epikblox-blank/public/songs.js';

export const PROFILE_SONG_OWNERS = Object.freeze(['gnarpy', 'bustus', 'bob']);
export const MIN_CLIP_SECONDS = 1;
export const MAX_CLIP_SECONDS = 600;
export const MAX_START_SECONDS = 7200;

const headers = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'};
const reply = (data, status = 200) => Response.json(data, {status, headers});
const round = value => Math.round(value * 10) / 10;

export const canSetProfileSong = username =>
  typeof username === 'string' && PROFILE_SONG_OWNERS.includes(username.trim().toLowerCase());

export function parseProfileSong(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {error: 'Send a song and a time range.'};
  const {songId, start, end} = body;
  if (!isUserSongId(songId)) return {error: 'Choose a song.'};
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) {
    return {error: 'Enter a start and an end time.'};
  }
  if (start < 0 || start > MAX_START_SECONDS) return {error: 'The start time is out of range.'};
  if (end <= start) return {error: 'The end time must be after the start time.'};
  const clipStart = round(start), clipEnd = round(end);
  if (clipEnd - clipStart < MIN_CLIP_SECONDS) return {error: 'The clip must be at least 1 second long.'};
  if (clipEnd - clipStart > MAX_CLIP_SECONDS) return {error: 'The clip can be at most 10 minutes long.'};
  return {value: {songId, start: clipStart, end: clipEnd}};
}

export async function readProfileSong(database, user) {
  const saved = user?.data?.profileSong;
  if (!saved || !isUserSongId(saved.songId)) return null;
  const song = await database.collection('songs').findOne(
    {_id: saved.songId, removed: {$ne: true}},
    {projection: {title: 1, artist: 1, ownerName: 1}}
  );
  if (!song) return null;
  return {
    id: saved.songId,
    title: song.title,
    artist: song.artist || '',
    creator: song.ownerName || '',
    start: Number(saved.start) || 0,
    end: Number(saved.end) || 0,
    audioUrl: songAudioUrl(saved.songId)
  };
}

export async function handleProfileSong(request, env, getUser, useDatabase) {
  const url = new URL(request.url);
  if (url.pathname.replace(/\/+$/, '') !== '/api/profile-song') return reply({error: 'Not found.'}, 404);
  const user = await getUser(request, env);
  if (!user) return reply({error: 'Please log in.'}, 401);
  if (activeBan(user)) return reply({error: 'This account is banned.'}, 403);
  const allowed = canSetProfileSong(user.username);

  if (request.method === 'GET') {
    return useDatabase(env, async database => reply({allowed, profileSong: await readProfileSong(database, user)}));
  }

  if (!['POST', 'DELETE'].includes(request.method)) {
    return new Response(null, {status: 405, headers: {...headers, Allow: 'GET, POST, DELETE'}});
  }
  if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return reply({error: 'Forbidden.'}, 403);
  }
  if (!allowed) return reply({error: 'Only Gnarpy, Bustus and Bob can set a profile song.'}, 403);

  if (request.method === 'DELETE') {
    return useDatabase(env, async database => {
      await database.collection('users').updateOne({_id: user._id}, {$unset: {'data.profileSong': ''}});
      return reply({removed: true});
    });
  }

  const text = await request.text();
  if (text.length > 2048) return reply({error: 'The request is too large.'}, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return reply({error: 'Send valid JSON.'}, 400);
  }
  const parsed = parseProfileSong(body);
  if (parsed.error) return reply({error: parsed.error}, 400);

  return useDatabase(env, async database => {
    const song = await database.collection('songs').findOne({_id: parsed.value.songId, removed: {$ne: true}}, {projection: {_id: 1}});
    if (!song) return reply({error: 'That song does not exist.'}, 404);
    const profileSong = {...parsed.value, updatedAt: new Date()};
    await database.collection('users').updateOne({_id: user._id}, {$set: {'data.profileSong': profileSong}});
    return reply({saved: true, profileSong: await readProfileSong(database, {data: {profileSong}})});
  });
}
