import {issueScreenSession93} from './screen-effects93.js';
import {bodyTypeFor} from './avatar-rig.js';
import {activeBan,bannedResponse} from './moderation.js';
import {communityRestriction,restrictionResponse} from './community-policy.js';
import {materialFor} from '../epikblox-blank/public/avatar-materials.js';
import {gameById} from '../epikblox-blank/public/game-definitions.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {cleanFace} from '../epikblox-blank/public/faces.js';
import {creationIdsOf} from '../epikblox-blank/public/creations.js';
import {findPreview,hasVersion} from './place-publications.js';
import {buildAccessQuery} from './build-collaboration.js';
import {communityAppClient,communityAppRequired} from './community-access.js';
export async function handleMultiplayerTicket(request, env, getSignedInUser,useDatabase) {
  const reply = (body, status = 200) => Response.json(body, {
    status,
    headers: {'Cache-Control': 'no-store'}
  });

  if (request.method !== 'POST') {
    return reply({error: 'Use POST.'}, 405);
  }

  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return reply({error: 'Invalid origin.'}, 403);
  }

  // Apply this inside the shared handler too: the legacy portable relay must
  // not bypass the website's app-only join policy.
  if (!communityAppClient(request, env)) return communityAppRequired();

  if (
    !env.MULTIPLAYER_SECRET ||
    env.MULTIPLAYER_SECRET.length < 32 ||
    !env.MULTIPLAYER_URL
  ) {
    return reply({error: 'Multiplayer settings are missing in Cloudflare.'}, 503);
  }

  let server;

  try {
    server = new URL(env.MULTIPLAYER_URL);
    if (server.protocol !== 'wss:') throw new Error();
    server.pathname = '/';
    server.search = '';
    server.hash = '';
  } catch {
    return reply({error: 'MULTIPLAYER_URL must start with wss://.'}, 503);
  }

  const user = await getSignedInUser(request, env);

  if (!user) {
    return reply({error: 'Please log in again.'}, 401);
  }

  if(activeBan(user))return bannedResponse(user);
  const restriction=communityRestriction(user,env);
  if(restriction)return restrictionResponse(restriction);

  const gameId=new URL(request.url).searchParams.get('game')||'crossroads';
  const joinUrl=new URL(request.url);
  let serverId=joinUrl.searchParams.get('serverId')||undefined;
  if(!serverId){try{const page=new URL(request.headers.get('Referer'));if(page.origin===joinUrl.origin&&/^\/(?:new\/)?play\//.test(page.pathname))serverId=page.searchParams.get('serverId')||undefined;}catch{}}
  if(serverId&&!/^[a-f0-9-]{36}$/.test(serverId))return reply({error:'Invalid game server.'},400);
  let appClient;
  const build=/^build:([a-f0-9-]{36})$/.exec(gameId);
  const preview=/^preview:([a-f0-9-]{36})$/.exec(gameId);
  if(preview){
    const allowed=useDatabase&&await useDatabase(env,db=>findPreview(db,preview[1],user.playerId,{includeWorld:false,env}));
    if(!allowed)return reply({error:'This Studio play test is no longer available.'},404);
    appClient=communityAppClient(request,env);
  }else if(build){
    const place=useDatabase&&await useDatabase(env,db=>db.collection('privateBuildGames').findOne({id:build[1],...buildAccessQuery(user)},{projection:{id:1}}));
    if(!place)return reply({error:'You do not have editing access to this game.'},404);
  }else if(!gameById(gameId)){
    const match=/^community:([1-9][0-9]{0,14}):([1-9][0-9]{0,14})$/.exec(gameId);
    if(match){appClient=communityAppClient(request,env);if(!appClient)return communityAppRequired();}
    const place=match&&useDatabase&&await useDatabase(env,db=>hasVersion(db,Number(match[1]),Number(match[2])));
    if(place===false)return reply({error:'This game version is unavailable. Refresh to choose a published version.'},409);
    if(!place)return reply({error:'Game not found.'},404);
  }

  const defaults = {
    head: '#f5cd30',
    torso: '#0d69ac',
    leftarm: '#f5cd30',
    rightarm: '#f5cd30',
    leftleg: '#4b974b',
    rightleg: '#4b974b'
  };

  const colors = Object.fromEntries(
    Object.entries(defaults).map(([name, fallback]) => {
      const value = user.data?.bodyColors?.[name];

      return [
        name,
        typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
          ? value
          : fallback
      ];
    })
  );

  const now = Math.floor(Date.now() / 1000);

  const payload = {
    sub: String(user._id),
    playerId: Number.isSafeInteger(user.playerId)?user.playerId:0,
    authVersion: user.moderation?.authVersion||0,
    name: user.username,
    bodyType:bodyTypeFor(user),
    material: materialFor(user.username,user.data?.avatarMaterial),
    equippedItems: [
      ...CATALOG_ITEMS.filter(item=>user.data?.ownedItems?.includes(item.id)&&user.data?.equippedItems?.includes(item.id)).map(item=>item.id),
      ...creationIdsOf(user.data?.equippedItems).filter(id=>user.data?.ownedItems?.includes(id))
    ],
    face: cleanFace(user.data?.face),
    colors,
    gameId,
    ...(serverId?{serverId}:{}),
    aud: 'epikblox-test',
    iat: now,
    exp: now + 60,
    jti: crypto.randomUUID()
  };
  if(env.PORTABLE_CLIENT===true)payload.portable=true;
  if(appClient)payload.appClient=appClient;

  const encode = bytes => btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

  const encoder = new TextEncoder();
  const body = encode(encoder.encode(JSON.stringify(payload)));

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.MULTIPLAYER_SECRET),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(body)
  );

  return reply({
    token: body + '.' + encode(new Uint8Array(signature)),
    ...(!preview?{screenSession:await issueScreenSession93(payload,env.MULTIPLAYER_SECRET)}:{}),
    server: server.href
  });
}
