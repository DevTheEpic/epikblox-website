import {signModerationRequest} from './moderation-auth.js';

async function fetchRoom(origin,secret,gameId,path,data,purpose) {
  const body = JSON.stringify(data);
  const response = await fetch(new URL('/api/build/internal/'+path,origin), {
    method:'POST', headers:await signModerationRequest(secret,body,purpose), body,
    redirect:'error', signal:AbortSignal.timeout(12000)
  });
  if (!response.ok) throw Object.assign(Error('Game version or play test is unavailable.'),{status:response.status});
  const room = await response.json();
  if (room.gameId !== gameId || (!data.checkOnly && !room.world)) throw Error('Invalid game version.');
  return room;
}

export function fetchPublishedRoom(origin,secret,gameId) {
  const match = /^community:([1-9][0-9]{0,14}):([1-9][0-9]{0,14})$/.exec(gameId);
  if (!match) throw Error('Invalid community game.');
  return fetchRoom(origin,secret,gameId,'publication',{placeId:Number(match[1]),revision:Number(match[2])},'published-room');
}

export function fetchPreviewRoom(origin,secret,gameId,playerId,checkOnly=false) {
  const match = /^preview:([a-f0-9-]{36})$/.exec(gameId);
  if (!match) throw Error('Invalid play test.');
  return fetchRoom(origin,secret,gameId,'preview',{id:match[1],playerId,checkOnly},'preview-room');
}

export function fetchPreviewAccess(origin,secret,gameId,playerIds) {
  const match = /^preview:([a-f0-9-]{36})$/.exec(gameId);
  if (!match) throw Error('Invalid play test.');
  return fetchRoom(origin,secret,gameId,'preview',{id:match[1],playerIds,checkOnly:true},'preview-room');
}
