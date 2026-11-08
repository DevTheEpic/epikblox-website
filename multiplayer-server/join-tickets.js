import {createHmac,timingSafeEqual} from 'node:crypto';
import {validServerId} from './room-admission.js';
import {materialFor} from './avatar-materials.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {cleanFace} from '../epikblox-blank/public/faces.js';
import {creationIdsOf} from '../epikblox-blank/public/creations.js';
export function createTicketVerifier({secret,usedTickets,hasGame}){
const parts=['head','torso','leftarm','rightarm','leftleg','rightleg'];
function verify(token,requirePortable=false,consume=true,allowConsumed=false) {
  if(typeof token!=='string'||token.length>2400) {
    throw new Error();
  }

  const pieces=token.split('.');
  if(pieces.length!==2)throw new Error();

  const expected=createHmac('sha256',secret)
    .update(pieces[0])
    .digest();

  const actual=Buffer.from(pieces[1],'base64url');

  if(actual.length!==expected.length||
     !timingSafeEqual(actual,expected)) {
    throw new Error();
  }

  const data=JSON.parse(
    Buffer.from(pieces[0],'base64url').toString()
  );

  const now=Math.floor(Date.now()/1000);

  if(data.aud!=='epikblox-test'||
     (data.serverId!==undefined&&!validServerId(data.serverId))||
     (requirePortable&&data.portable!==true)||
     !Number.isFinite(data.exp)||
     data.exp<=now||
     data.exp>now+65||
     !Number.isFinite(data.iat)||
     data.iat>now+5||
     typeof data.sub!=='string'||
     !data.sub||
     data.sub.length>100||
     typeof data.name!=='string'||
     !data.name||
     data.name.length>40||
     typeof data.jti!=='string'||
     (!allowConsumed&&usedTickets.has(data.jti))||
     (/^(community|preview):/.test(data.gameId||'')&&!['desktop','android'].includes(data.appClient))||
     !hasGame(data.gameId||'crossroads')) {
    throw new Error();
  }

  const colors={};

  for(const name of parts) {
    if(!/^#[0-9a-f]{6}$/i.test(data.colors?.[name])) {
      throw new Error();
    }

    colors[name]=data.colors[name];
  }

  if(consume)usedTickets.set(data.jti,data.exp);

  return {
    // A test character may coexist with this account's live character.
    // Keep authentication keyed to the signed account, independently of actors.
    ...(data.gameId?.startsWith('preview:')
      ? {id:data.gameId+':'+data.playerId,accountId:data.sub}
      : {id:data.sub}),
    playerId:Number.isSafeInteger(data.playerId)?data.playerId:0,
    authVersion:Number.isSafeInteger(data.authVersion)?data.authVersion:0,
    gameId:data.gameId||'crossroads',
    serverId:data.serverId,
    name:data.name,
    material:materialFor(data.name,data.material),
    equippedItems:[...CATALOG_ITEMS.filter(item=>Array.isArray(data.equippedItems)&&data.equippedItems.includes(item.id)).map(item=>item.id),...creationIdsOf(data.equippedItems)],
    face:cleanFace(data.face),
    colors
  };
}

return verify;
}
