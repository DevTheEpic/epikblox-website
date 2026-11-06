import {publicMemberFilter} from './players.js';
import {GAMES} from '../epikblox-blank/public/game-definitions.js';
import {placeSlug} from './place-ids.js';

export const SEARCH_PAGE_SIZE = 24;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export const compareGames125 = (a, b) => count(b.visits) - count(a.visits) || count(b.plays) - count(a.plays) || compareText(a.name.toLowerCase(), b.name.toLowerCase()) || compareText(a.key, b.key);
const reply = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

export function searchInput125(request) {
  const params = new URL(request.url).searchParams;
  const q = (params.get('q') || '').trim();
  if (q.length > 80) throw Error('Search must be 80 characters or fewer.');
  const page = key => {
    const raw = params.get(key) || '1';
    if (!/^[1-9][0-9]{0,3}$/.test(raw) || Number(raw) > 1000) throw Error('Invalid results page.');
    return Number(raw);
  };
  return {q, playersPage: page('playersPage'), gamesPage: page('gamesPage')};
}

export function playerPipeline125(q, page) {
  return [
    {$match: {...publicMemberFilter(), playerId: {$type: 'number', $gt: 0}, usernameKey: {$regex: escapeRegex(q.toLowerCase())}}},
    {$project: {_id: 0, username: 1, usernameKey: 1, playerId: 1}},
    {$lookup: {from: 'friendships', localField: 'playerId', foreignField: 'members', pipeline: [{$match: {status: 'accepted'}}, {$count: 'count'}], as: 'friendTotal'}},
    {$set: {friends: {$ifNull: [{$arrayElemAt: ['$friendTotal.count', 0]}, 0]}}},
    {$sort: {friends: -1, usernameKey: 1, playerId: 1}},
    {$facet: {rows: [{$skip: (page - 1) * SEARCH_PAGE_SIZE}, {$limit: SEARCH_PAGE_SIZE}], total: [{$count: 'count'}]}}
  ];
}

export function gamePipeline125(q, start, limit) {
  return [
    {$match: {placeId: {$type: 'number', $gt: 0}, name: {$regex: escapeRegex(q), $options: 'i'}}},
    {$project: {_id: 0, placeId: 1, name: 1, revision: 1}},
    {$set: {key: {$concat: ['community-', {$toString: '$placeId'}]}, sortName: {$toLower: '$name'}}},
    {$lookup: {from: 'gameStats', localField: 'key', foreignField: '_id', as: 'activity'}},
    {$set: {visits: {$ifNull: [{$arrayElemAt: ['$activity.visits', 0]}, 0]}, plays: {$ifNull: [{$arrayElemAt: ['$activity.plays', 0]}, 0]}}},
    {$sort: {visits: -1, plays: -1, sortName: 1, key: 1}},
    {$facet: {rows: [{$skip: start}, {$limit: limit}], total: [{$count: 'count'}]}}
  ];
}

export function mergeGamePage125(official, community, page) {
  const offset = (page - 1) * SEARCH_PAGE_SIZE;
  const start = Math.max(0, offset - official.length);
  return [...official, ...community].sort(compareGames125).slice(offset - start, offset - start + SEARCH_PAGE_SIZE);
}

export async function search125(request, useDatabase) {
  if (request.method !== 'GET') return new Response(null, {status: 405, headers: {Allow: 'GET'}});
  let input;
  try { input = searchInput125(request); } catch (error) { return reply({error: error.message}, 400); }
  const {q, playersPage, gamesPage} = input;
  const empty = {players: [], games: [], playersTotal: 0, gamesTotal: 0, playersPage, gamesPage, pageSize: SEARCH_PAGE_SIZE};
  if (q.length < 2) return reply({...empty, q});
  try {
    return await useDatabase(async db => {
      const official = Object.entries(GAMES).filter(([, game]) => game.name.toLowerCase().includes(q.toLowerCase())).map(([key, game]) => ({key, name: game.name, url: '/new/games/' + key, thumbnail: '/assets/places/' + key + '.png?v=2'}));
      const offset = (gamesPage - 1) * SEARCH_PAGE_SIZE, start = Math.max(0, offset - official.length);
      const [players, community, activity] = await Promise.all([
        /^[a-z0-9_]{2,20}$/i.test(q) ? db.collection('users').aggregate(playerPipeline125(q, playersPage), {maxTimeMS: 5000}).toArray() : Promise.resolve([{rows: [], total: []}]),
        db.collection('publishedGames').aggregate(gamePipeline125(q, start, SEARCH_PAGE_SIZE + official.length), {maxTimeMS: 5000}).toArray(),
        official.length ? db.collection('gameStats').find({_id: {$in: official.map(game => game.key)}}, {projection: {visits: 1, plays: 1}, maxTimeMS: 5000}).toArray() : Promise.resolve([])
      ]);
      const stats = new Map(activity.map(row => [row._id, row]));
      const games = mergeGamePage125(official.map(game => ({...game, visits: count(stats.get(game.key)?.visits), plays: count(stats.get(game.key)?.plays)})), (community[0]?.rows || []).map(game => ({key: game.key, name: game.name, visits: count(game.visits), plays: count(game.plays), url: '/new/games/' + game.placeId + '/' + placeSlug(game.name), thumbnail: '/api/community-games/' + game.placeId + '/thumbnail?camera=3&revision=' + (game.revision || 1)})), gamesPage);
      return reply({...empty, q, games, players: (players[0]?.rows || []).map(player => ({playerId: player.playerId, username: player.username, friends: count(player.friends), url: '/new/users/' + player.playerId, headshot: '/api/avatar-image?user=' + encodeURIComponent(player.username) + '&view=headshot&format=png'})), playersTotal: count(players[0]?.total?.[0]?.count), gamesTotal: count(community[0]?.total?.[0]?.count) + official.length, order: {players: 'friends', games: 'visits'}});
    });
  } catch { return reply({error: 'Search is temporarily unavailable. Please try again.'}, 503); }
}
