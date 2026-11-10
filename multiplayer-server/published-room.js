import {PAGE_TYPE,readPagedRoom,restorePublishedMapParts} from '../src/world-pages.js';
import {signModerationRequest} from './moderation-auth.js';

async function fetchRoom(origin,secret,gameId,path,data,purpose) {
  const body = JSON.stringify(data);
  const headers=new Headers(await signModerationRequest(secret,body,purpose));
  if(!data.checkOnly)headers.set('Accept',PAGE_TYPE+', application/json');
  const opening=new AbortController();
  const openingTimer=setTimeout(()=>opening.abort(new Error('Game room did not respond.')),12000);
  let response;
  try{
    response=await fetch(new URL('/api/build/internal/'+path,origin),{
      method:'POST',headers,body,redirect:'error',
      signal:AbortSignal.any([opening.signal,AbortSignal.timeout(data.checkOnly?12000:120000)])
    });
  }finally{clearTimeout(openingTimer);}
  if (!response.ok) throw Object.assign(Error('Game version or play test is unavailable.'),{status:response.status});
  const paged=response.headers.get('content-type')?.split(';')[0]===PAGE_TYPE;
  const room=paged?await readPagedRoom(response):await response.json();
  if(paged && path==='publication')room.world=restorePublishedMapParts(room.world);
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
