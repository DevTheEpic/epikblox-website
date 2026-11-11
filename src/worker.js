import {handleGameplayLab97} from './gameplay-lab97.js';
import {registrationPolicy,isSignupPath,canonicalSignupPath,signupClosedResponse} from './registration-policy.js';
import {handleRegistrationAdmin} from './registration-admin.js';
import {handleDiscordRecovery109} from './discord-recovery109.js';
import {handleDiscordRecoveryAdmin109} from './discord-recovery-admin109.js';
import {SCREEN_EFFECTS93,ScreenEffectStore93,handleScreenEffects93} from './screen-effects93.js';
import {canChooseBodyType,bodyTypeFor,validateBodyType} from './avatar-rig.js';
import {handleGameServers} from './game-servers.js';
import {handleGameOwner} from './game-owner76.js';
import {handleRecentGames} from './recent-games78.js';
import {handleInventory} from './inventory.js';
import {ensureBetaBadges} from './account-badges.js';
import {UI_RESOLVED,currentSiteRedirect,currentSiteURL} from './site-routing.js';
import {retiredPage} from './retired-pages.js';
import {handleAvatarImage} from './avatar-image.js';
import {canUploadPackages} from './package-access.js';
import {handleAccountBio} from './account-bio.js';
import {handleAccountDiscord} from './account-discord.js';
import {handlePolicy,communityStatus,communityRestriction} from './community-policy.js';
import {handleWindowsDownload} from './download.js';
import {DatabasePool} from './database-pool.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {appealsPage,handleAppeals,handleAdminAppeals} from './appeals.js';
import {canBuild} from './build-access.js';
import {handleGameTransport} from './game-transport.js';
import {isBotName} from './username-policy.js';
import {applyAccountNetwork,readOnlyRuntimeRequest} from './account-access.js';
import {TRUSTED_NETWORK_KEY,networkKey,findNetworkBan,networkBlockedResponse} from './network-bans.js';
import {handleCommunityGames} from './community-games.js';
import {handleBotCleanup} from './bot-cleanup.js';
import {consumeLoginAttempt,throttledLogin} from './login-throttle.js';
import {handleAccountEmail,normalizeEmail,ensureEmailIndexes} from './account-email.js';
import {handleAccountSecurity,handlePasswordReset} from './account-security.js';
import {queueLoginEmail,queueBanEmail,startAccountMailDelivery,flushAccountEmails} from './account-notifications.js';
import {signModerationRequest,verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {consumeSecondFactor} from './totp.js';
import {handlePresence} from './presence.js';
import {handlePrivateChat} from './private-chat.js';
import {handleFriends} from './friends.js';
import {handlePlayerReports} from './player-reports.js';
import {handleAccountStats} from './player-stats.js';
import {handleStatsEvents} from './game-stats.js';
import {handleAdminAuditEvents} from './admin-audit.js';
import {handleBuild,buildPath} from './build.js';
import {handleAssets} from './asset-registry.js';
import {handleToolboxModels} from './toolbox-models.js';
import {handleAssetPage,assetPagePath} from './asset-pages.js';
import {handleCatalog} from './catalog.js';
import {handleCreate,handleCreations,handleSongs} from './create.js';
import {handleProfileSong} from './profile-song.js';
import {handleAdminCreations} from './creations-admin.js';
import {canCreate} from '../epikblox-blank/public/creators.js';
import {handleGameActivity} from './game-activity.js';
import {handleFaces} from './faces.js';
import {isFaceId,BUILT_IN_FACES} from '../epikblox-blank/public/faces.js';
import {accountBan,activeBan,permissionsFor,isOwner,bannedResponse,banPage,adminPage,handleAdmin,handleModerationStatus} from './moderation.js';
import {materialIds,canChooseMaterial,materialFor} from '../epikblox-blank/public/avatar-materials.js';
import { MongoClient } from "mongodb";
import { handleGameRatings,handleRatingSummaries } from "./game-ratings.js";
import {createPlayer,ensurePlayerIds,handlePlayers,publicMemberFilter} from "./players.js";
import { handleMultiplayerTicket } from "./multiplayer.js";
import { handlePageRequest } from "./not-found.js";
import { handlePortableRequest } from "./portable-api.js";
import { handlePortableBridge } from "./portable-bridge.js";
import {handleNewPageRequest} from './new-page-routing.js';

const DATABASE_NAME = "epikblox";

const SESSION_COOKIE = "__Host-epikblox_session";
const SESSION_LENGTH_SECONDS = 60 * 60 * 24 * 7;
const PASSWORD_ITERATIONS = 100000;
const PROTECTED_PAGES = new Set();
const encoder = new TextEncoder();

function bytesToBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function safeEqual(first, second) {
  if (first.length !== second.length) return false;

  let difference = 0;

  for (let index = 0; index < first.length; index++) {
    difference |= first[index] ^ second[index];
  }

  return difference === 0;
}

async function derivePassword(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations
    },
    key,
    256
  );

  return new Uint8Array(bits);
}

async function createPasswordRecord(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(password, salt, PASSWORD_ITERATIONS);

  return {
    algorithm: "PBKDF2-HMAC-SHA256",
    iterations: PASSWORD_ITERATIONS,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hash)
  };
}

async function verifyPassword(password, stored) {
  if (
    !stored ||
    stored.algorithm !== "PBKDF2-HMAC-SHA256" ||
    !Number.isInteger(stored.iterations)
  ) {
    return false;
  }

  try {
    const hash = await derivePassword(
      password,
      base64ToBytes(stored.salt),
      stored.iterations
    );

    return safeEqual(hash, base64ToBytes(stored.hash));
  } catch {
    return false;
  }
}

async function hashSessionToken(token) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(token)
  );

  return bytesToBase64Url(new Uint8Array(hash));
}

function createRandomToken() {
  return bytesToBase64Url(
    crypto.getRandomValues(new Uint8Array(32))
  );
}

function readCookie(request, cookieName) {
  const header = request.headers.get("Cookie");

  if (!header) return null;

  for (const cookie of header.split(";")) {
    const [name, ...value] = cookie.trim().split("=");

    if (name === cookieName) {
      return value.join("=");
    }
  }

  return null;
}

function createSessionCookie(token, persistent=false) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${persistent?60*60*24*400:SESSION_LENGTH_SECONDS}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function redirect(location, cookie = null) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store"
  });

  if (cookie) {
    headers.append("Set-Cookie", cookie);
  }

  return new Response(null, {
    status: 303,
    headers
  });
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

function requestIsSameOrigin(request) {
  const origin = request.headers.get("Origin");

  return !origin || origin === new URL(request.url).origin;
}

function safeLogError(error) {
  const message = String(error?.message ?? "Unknown error")
    .replace(
      /mongodb(?:\+srv)?:\/\/[^@\s]+@/gi,
      "mongodb://[redacted]@"
    );

  console.error(
    error?.name ?? "Error",
    error?.code ?? "",
    message
  );
}

const REQUEST_DATABASE=Symbol('request-database');
async function useDatabase(env,callback){
 const withBeta=async database=>{if(!env[REQUEST_DATABASE]?.runtimeRead)await ensureBetaBadges(database);return callback(database);};
 if(typeof env.USE_DATABASE==='function')return env.USE_DATABASE(withBeta);
 if(!env.MONGODB_URI)throw Error('MONGODB_URI secret is missing');
 const scope=env[REQUEST_DATABASE];
 if(!scope)throw Error('Missing database request context');
 if(!scope.promise){
  scope.client=new MongoClient(env.MONGODB_URI,{maxPoolSize:1,minPoolSize:0,serverSelectionTimeoutMS:5000});
  scope.promise=scope.client.connect().then(client=>client.db(DATABASE_NAME));
 }
 return withBeta(await scope.promise);
}

async function ensureIndexes(database) {
  await ensureDatabaseSetup(database,'account-indexes-v1',()=>Promise.all([
    ensureEmailIndexes(database),
    database.collection('loginAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_login_attempts'}),
    database.collection('networkBans').createIndex({key:1,expiresAt:1},{name:'network_ban_lookup'}),
    database.collection('networkBans').createIndex({sourceId:1},{name:'network_ban_source'}),
    database.collection("users").createIndex(
      { usernameKey: 1 },
      {
        unique: true,
        name: "unique_username"
      }
    ),
    database.collection("sessions").createIndex(
      { expiresAt: 1 },
      {
        expireAfterSeconds: 0,
        name: "expire_sessions"
      }
    )
  ]));
}

async function createSession(database, userId, credentialVersion=0) {
  const token = createRandomToken();
  const tokenHash = await hashSessionToken(token);
  const now = new Date();

  await database.collection("sessions").insertOne({
    tokenHash,
    userId,
    credentialVersion,
    createdAt: now,
    expiresAt: new Date(
      now.getTime() + SESSION_LENGTH_SECONDS * 1000
    )
  });

  return token;
}

async function handleSignup(request, env) {
  if (!requestIsSameOrigin(request)) {
    return new Response("Forbidden", { status: 403 });
  }

  if(!(await useDatabase(env,registrationPolicy)).enabled)return signupClosedResponse(request,{portable:env.PORTABLE_CLIENT});

  const key=await networkKey(request,env);
  if(key&&await useDatabase(env,db=>findNetworkBan(db,[key])))return networkBlockedResponse(request);

  const form = await request.formData();
  const username = String(form.get("characterName") ?? "").trim();
  const usernameKey = username.toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)||isBotName(username)) {
    return redirect("/signup?error=invalid_name");
  }

  if (password.length < 8 || password.length > 128) {
    return redirect("/signup?error=invalid_password");
  }

  const passwordRecord = await createPasswordRecord(password);

  return useDatabase(env, async database => {
    await ensureIndexes(database);

    const users = database.collection("users");

    if (await users.findOne({ usernameKey })) {
      return redirect("/signup?error=name_taken");
    }

    const now = new Date();
    let result;

    try {
      result = await createPlayer(database, {
        username,
        usernameKey,
        networkKeys:key?[key]:[],
        password: passwordRecord,
        data: {
          bobux: 0,
          isBetaUser: true,
          joinedAt: now
        },
        createdAt: now,
        updatedAt: now
      });
    } catch (error) {
      if(error?.code==='SIGNUPS_DISABLED')return signupClosedResponse(request,{portable:env.PORTABLE_CLIENT});
      if (error?.code === 11000) {
        return redirect("/signup?error=name_taken");
      }

      throw error;
    }

    const token = await createSession(database, result.insertedId);

    return redirect("/", createSessionCookie(token));
  });
}

async function handleLogin(request, env, context) {
  if (!requestIsSameOrigin(request)) {
    return new Response("Forbidden", { status: 403 });
  }

  const form = await request.formData();

  const identifier = String(
    form.get("identifier") ?? form.get("characterName") ?? form.get("username") ?? form.get("email") ?? ""
  ).trim();

  const password = String(form.get("password") ?? "");

  const email=normalizeEmail(identifier);
  if ((!email&&!/^[A-Za-z0-9_]{3,20}$/.test(identifier)) || !password || password.length>128) {
    return redirect("/login?error=invalid_login");
  }

  return useDatabase(env, async database => {
    await ensureIndexes(database);

    let user = await database.collection("users").findOne(email?
      {emailKey:email,emailVerifiedAt:{$gt:new Date(0)}}:
      {usernameKey:identifier.toLowerCase()}
    );

    // Username and email aliases share one account throttle.
    const attempt=await consumeLoginAttempt(database,request,env,user?.usernameKey||user?.username||identifier);
    if(!attempt.allowed)return throttledLogin(attempt.retryAfter);

    if (!user || !await verifyPassword(password, user.password)) {
      return redirect("/login?error=invalid_login");
    }

    if(!await consumeSecondFactor(database,env,user,String(form.get('twoFactorCode')??'')))return redirect('/login?error=invalid_factor');

    user=await applyAccountNetwork(request,env,database,user);
    if(!user)return redirect("/login?error=invalid_login");
    const token = await createSession(database, user._id,user.credentialVersion||0);

    try{
      const queued=await queueLoginEmail(database,env,user,crypto.randomUUID());
      const ban=activeBan(user);
      const banQueued=ban?await queueBanEmail(database,env,user,ban,{ipOnly:!accountBan(user)}):false;
      if(queued||banQueued)await startAccountMailDelivery(env,useDatabase,context);
    }catch{console.error('Account login email could not be queued.');}

    return redirect(activeBan(user)?"/banned":"/", createSessionCookie(token));
  });
}

const signedInRequests=new WeakMap();
function getSignedInUser(request,env) {
  if(!signedInRequests.has(request))signedInRequests.set(request,loadSignedInUser(request,env));
  return signedInRequests.get(request);
}
async function loadSignedInUser(request, env) {
  const token = readCookie(request, SESSION_COOKIE);

  if (!token) return null;

  const tokenHash = await hashSessionToken(token);

  return useDatabase(env, async database => {
    const session = await database.collection("sessions").findOne({
      tokenHash,
      $or: [{expiresAt: { $gt: new Date() }}, {persistent:true, expiresAt:null}]
    });

    if (!session) return null;

    const user=await database.collection("users").findOne(
      { _id: session.userId },
      {
        projection: {
          username: 1,
          playerId: 1,
          credentialVersion: 1,
          policyAcceptance: 1,
          discord: 1,
          moderation: 1,
          networkKeys: 1,
          data: 1
        }
      }
    ) ?? null;
    if(user&&(session.credentialVersion||0)!==(user.credentialVersion||0))return null;
    return applyAccountNetwork(request,env,database,user);
  });
}

async function handlePersistentSession(request, env) {
  if(request.method!=='POST')return json({error:'Use POST.'},405);
  if(!requestIsSameOrigin(request))return json({error:'Forbidden.'},403);
  const user=await getSignedInUser(request,env);
  if(!user)return json({error:'Log in to keep this device signed in.'},401);
  const token=readCookie(request,SESSION_COOKIE),tokenHash=await hashSessionToken(token);
  const result=await useDatabase(env,db=>db.collection('sessions').updateOne(
    {tokenHash,userId:user._id},{$set:{persistent:true,expiresAt:null}}
  ));
  if(!result.matchedCount)return json({error:'This session has ended.'},401);
  return new Response(JSON.stringify({saved:true}),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':createSessionCookie(token,true)}});
}

async function handleCurrentUser(request, env) {
  const user = await getSignedInUser(request, env);

  if (!user) {
    return json({ loggedIn: false });
  }

  if (!user.playerId) {
    user.playerId = await useDatabase(env, async database => {
      await ensurePlayerIds(database);
      const numbered = await database.collection("users").findOne({_id:user._id}, {projection:{playerId:1}});
      return numbered?.playerId;
    });
  }

  return json({
    loggedIn: true,
    admin: permissionsFor(user).length>0,
    owner: isOwner(user),
    canCreate: canCreate(user.username),
    canBuild: canBuild(user),
    canUploadPackages:canUploadPackages(user),
    canChooseBodyType:canChooseBodyType(user),
    playerId: user.playerId,
    username: user.username,
    community: communityStatus(user,env),
    data: {...user.data,bodyType:bodyTypeFor(user)}
  });
}

async function handleLogout(request, env) {
  if (!requestIsSameOrigin(request)) {
    return new Response("Forbidden", { status: 403 });
  }

  const token = readCookie(request, SESSION_COOKIE);

  if (token) {
    const tokenHash = await hashSessionToken(token);

    await useDatabase(env, database =>
      database.collection("sessions").deleteOne({ tokenHash })
    );
  }

  return redirect("/login", clearSessionCookie());
}

async function handleSaveBodyColors(request, env) {
  if (request.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST" }
    });
  }

  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    return json({ error: "Forbidden" }, 403);
  }

  const contentType = request.headers.get("Content-Type")
    ?.split(";")[0].trim().toLowerCase();

  if (contentType !== "application/json") {
    return json({ error: "Expected JSON" }, 415);
  }

  const user = await getSignedInUser(request, env);

  if (!user) {
    return json({ error: "Log in to save your character." }, 401);
  }

  let body;
  let text = "";
  let length = 0;

  const reader = request.body?.getReader();

  if (!reader) {
    return json({ error: "Missing colors" }, 400);
  }

  const decoder = new TextDecoder();

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      length += value.byteLength;

      if (length > 1024) {
        await reader.cancel();
        return json({ error: "Request too large" }, 413);
      }

      text += decoder.decode(value, { stream: true });
    }

    body = JSON.parse(text + decoder.decode());
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  } finally {
    reader.releaseLock();
  }

  const keys = [
    "head",
    "torso",
    "leftarm",
    "rightarm",
    "leftleg",
    "rightleg"
  ];

  const allowed = new Set([
    "#f5cd30",
    "#c4281c",
    "#0d69ac",
    "#4b974b",
    "#da8541",
    "#7b2e8d",
    "#ff98dc",
    "#7c5c46",
    "#f2f3f3",
    "#a3a2a5",
    "#1b2a35"
  ]);

  const colors = body?.colors;

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(key => !["colors","material","face","bodyType"].includes(key)) ||
    !colors ||
    typeof colors !== "object" ||
    Array.isArray(colors) ||
    Object.keys(colors).length !== keys.length ||
    !keys.every(key =>
      Object.hasOwn(colors, key) && allowed.has(colors[key])
    )
  ) {
    return json({
      error: "Choose a preset color for every body part."
    }, 400);
  }

  const bodyTypeError=validateBodyType(user,body.bodyType);
  if(bodyTypeError)return json({error:bodyTypeError.error},bodyTypeError.status);

  if(body.face!==undefined){
    if(!isFaceId(body.face))return json({error:"Choose a valid face."},400);
    if(!BUILT_IN_FACES.includes(body.face)){
      const found=await useDatabase(env,database=>database.collection("faces").countDocuments({_id:body.face}));
      if(!found)return json({error:"Choose a valid face."},400);
    }
  }

  const changeMaterial = Object.hasOwn(body, "material");

  if (changeMaterial && !canChooseMaterial(user.username)) {
    return json({ error: "Material selection is not available for this account." }, 403);
  }

  if (changeMaterial && !materialIds.includes(body.material)) {
    return json({ error: "Choose a valid material." }, 400);
  }

  const clean = Object.fromEntries(
    keys.map(key => [key, colors[key]])
  );

  const result = await useDatabase(env, database =>
    database.collection("users").updateOne(
      { _id: user._id },
      {
        $set: {
          "data.bodyColors": clean,
          ...(body.bodyType!==undefined?{"data.bodyType":body.bodyType}:{}),
          ...(body.face ? {"data.face":body.face} : {}),
          ...(changeMaterial ? { "data.avatarMaterial": body.material } : {}),
          updatedAt: new Date()
        }
      }
    )
  );

  if (!result.matchedCount) {
    return json({ error: "Account no longer exists." }, 401);
  }

  return json({ saved: true });
}

async function dispatch(request, env, context) {
    const url = new URL(request.url);
    const path = url.pathname;
    if(/^\/(?:games|play)\/buildings(?:\/|\/index.html)?$/.test(path))return redirect("/games");

    if (path === "/api/portable-bridge") return handlePortableBridge(request);

    if (path === "/api/portable") {
      const portableNetworkKey=await networkKey(request,env);
      return handlePortableRequest(request, internal => worker.fetch(internal, {
        ...env, PORTABLE_CLIENT: true, [TRUSTED_NETWORK_KEY]:portableNetworkKey
      },context));
    }

    try {
      if(path==='/api/gameplay-lab97'||path.startsWith('/api/gameplay-lab97/'))return await handleGameplayLab97(request,env,getSignedInUser);
      // Linking, legal review, sign-out and appeals remain available while
      // community access is restricted. All game ticket transports share this API.
      if(path==='/api/policy')return await handlePolicy(request,env,getSignedInUser,useDatabase);
      if(path==='/api/policy/reject'){
        if(request.method!=='POST'||request.headers.get('Origin')!==url.origin)return json({error:'Forbidden.'},403);
        return await handleLogout(request,env);
      }
      if(path.startsWith('/api/account/discord'))return await handleAccountDiscord(request,env,getSignedInUser,useDatabase,verifyPassword);
      if(/^\/play(?:\/|$)/.test(path)){
        const player=await getSignedInUser(request,env);
        if(activeBan(player))return redirect('/banned');
        const restriction=communityRestriction(player,env);
        if(restriction)return redirect('/account?restricted='+restriction.code+(restriction.code==='DISCORD_REQUIRED'?'#discord-settings':''));
      }
      if(/^\/api\/game-transport\/?$/.test(path))return await handleGameTransport(request,env);
      if(path==='/api/toolbox/models'||path.startsWith('/api/toolbox/models/'))return await handleToolboxModels(request,env,getSignedInUser,useDatabase);
      if(path==='/api/assets'||path.startsWith('/api/assets/'))return await handleAssets(request,env,getSignedInUser,useDatabase);
      if(assetPagePath(path))return await handleAssetPage(request,env,getSignedInUser,useDatabase);
      if(buildPath(path))return await handleBuild(request,env,getSignedInUser,useDatabase);
      if(/^\/(?:api\/)?create(?:\/|$)/i.test(path))return await handleCreate(request,env,getSignedInUser,useDatabase);
      const sharedHeaderRequest =
        path === "/index.html" &&
        url.searchParams.get("shared-header") === "1" &&
        request.headers.get("Sec-Fetch-Dest") !== "document";

      if (
        request.method === "GET" &&
        PROTECTED_PAGES.has(path) &&
        !sharedHeaderRequest
      ) {
        const user = await getSignedInUser(request, env);

        if (!user) {
          return redirect("/signup");
        }
      }

      if (isSignupPath(path)) {
        if(request.method==='POST')return await handleSignup(request,env);
        if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD, POST','Cache-Control':'no-store'}});
        if(!(await useDatabase(env,registrationPolicy)).enabled)return signupClosedResponse(request,{portable:env.PORTABLE_CLIENT});
      }

      if (path === "/login" && request.method === "POST") {
        return await handleLogin(request, env, context);
      }

      if (path === "/logout" && request.method === "POST") {
        return await handleLogout(request, env);
      }

      if(['/api/password-reset/request','/api/password-reset/complete'].includes(path))return await handlePasswordReset(request,env,useDatabase,createPasswordRecord);
      if(path.startsWith('/api/password-reset/discord/'))return await handleDiscordRecovery109(request,env,useDatabase);

      if(path==='/api/games/live')return handleGameActivity(request,env);
      if(path==='/api/games/owner')return await handleGameOwner(request,env,useDatabase);
      if(path==='/api/games/recent')return await handleRecentGames(request,env,getSignedInUser,useDatabase);
      if(path==='/api/games/servers')return handleGameServers(request,env);
      if(path==='/api/games/ratings')return await handleRatingSummaries(request,env,useDatabase);
      if(path==='/api/internal/moderation')return await handleModerationStatus(request,env,useDatabase);
      if(path==='/api/internal/game-stats')return await handleStatsEvents(request,env,useDatabase);
      if(path==='/api/internal/admin-audit')return await handleAdminAuditEvents(request,env,useDatabase);
      // Appeals must remain reachable while the account or network is banned.
      if(/^\/appeals(?:\/|\/index.html)?$/.test(path)&&request.method==='GET')return appealsPage();
      if(path==='/api/appeals')return await handleAppeals(request,env,getSignedInUser,useDatabase);
      if(/^\/banned(?:\/|\/index.html)?$/.test(path)) {
        const user=await getSignedInUser(request,env);
        return user?banPage(user):redirect('/login');
      }
      const publicRead=['GET','HEAD'].includes(request.method)&&(path==='/api/avatar-image'||path==='/api/avatar-profile'||path==='/api/members'||path==='/api/faces'||path.startsWith('/api/faces/')||path.startsWith('/api/catalog/creations')||path.startsWith('/api/catalog/songs')||path.startsWith('/api/community-games'));
      if(path.startsWith('/api/')&&!publicRead||/^\/(?:play|admin)(?:\/|$)/.test(path)) {
        const user=await getSignedInUser(request,env);
        if(activeBan(user))return path.startsWith('/api/')?bannedResponse(user):redirect('/banned');
      }
      if(/^\/admin(?:\/|\/index.html)?$/.test(path))return adminPage(await getSignedInUser(request,env));
      if(path==='/api/avatar-image'||path==='/api/avatar-profile')return await handleAvatarImage(request,env,useDatabase,resource=>dispatch(resource,env,context));
      if(path==='/api/faces'||path==='/api/admin/faces'||/^\/api\/faces\/[a-z0-9-]{1,32}\/image$/.test(path))return await handleFaces(request,env,getSignedInUser,useDatabase);
      if(path==='/api/community-games'||path.startsWith('/api/community-games/')||path.startsWith('/games/community/')||/^\/(?:games|play\/community)\/[1-9][0-9]*(?:\/|$)/.test(path))return await handleCommunityGames(request,env,useDatabase);
      if(path==='/api/admin/bot-cleanup')return await handleBotCleanup(request,env,await getSignedInUser(request,env),useDatabase);
      if(path==='/api/admin/signups')return await handleRegistrationAdmin(request,env,getSignedInUser,useDatabase);
      if(path==='/api/admin/discord-recovery')return await handleDiscordRecoveryAdmin109(request,env,getSignedInUser,useDatabase,verifyPassword);
      if(path==='/api/admin/appeals'||path==='/api/admin/appeals/action')return await handleAdminAppeals(request,env,getSignedInUser,useDatabase);
      if(path==='/api/admin/player-reports')return await handlePlayerReports(request,env,getSignedInUser,useDatabase);
      if(path==='/api/admin/creations'||path==='/api/admin/creations/file')return await handleAdminCreations(request,env,getSignedInUser,useDatabase);
      if(path.startsWith('/api/admin/'))return await handleAdmin(request,env,getSignedInUser,useDatabase,undefined,context);

      if (path === "/api/multiplayer-ticket") {
        return await handleMultiplayerTicket(request, env, getSignedInUser,useDatabase);
      }

      if(path==='/api/account/session/persist')return await handlePersistentSession(request,env);
      if (path === "/api/me" && request.method === "GET") {
        return await handleCurrentUser(request, env);
      }

      if(['/api/account/email','/api/account/email/send','/api/account/email/verify'].includes(path)) {
        return await handleAccountEmail(request,env,getSignedInUser,useDatabase,verifyPassword);
      }
      if(['/api/account/security','/api/account/security/setup','/api/account/security/enable','/api/account/security/disable'].includes(path))return await handleAccountSecurity(request,env,getSignedInUser,useDatabase,verifyPassword);
      if(path==='/api/player-reports')return await handlePlayerReports(request,env,getSignedInUser,useDatabase);
      if(path==='/api/game-screen93')return await handleScreenEffects93(request,env,getSignedInUser);
      if(path==='/api/presence')return await handlePresence(request,env,getSignedInUser,useDatabase);
      if(path==='/api/social'||path==='/api/chat'||path.startsWith('/api/chat/'))return await handlePrivateChat(request,env,getSignedInUser,useDatabase);
      if(path==='/api/inventory'||/^\/inventory\/?$/.test(path)||/^\/users\/[1-9][0-9]{0,14}\/inventory\/?$/.test(path))return await handleInventory(request,env,getSignedInUser,useDatabase);
      if(path==='/api/friends')return await handleFriends(request,env,getSignedInUser,useDatabase);
      if(path==='/api/account/bio')return await handleAccountBio(request,env,getSignedInUser,useDatabase);
      if(path==='/api/account/stats')return await handleAccountStats(request,env,getSignedInUser,useDatabase);

      if(path==='/api/catalog/creations'||/^\/api\/catalog\/creations\/[a-f0-9-]{36}(?:\/(?:image|model))?$/.test(path))return await handleCreations(request,env,useDatabase);
      if(path==='/api/catalog/songs'||/^\/api\/catalog\/songs\/[a-f0-9-]{36}\/audio$/.test(path))return await handleSongs(request,env,useDatabase);
      if(['/api/catalog','/api/catalog/buy','/api/avatar/equip'].includes(path))return await handleCatalog(request,env,getSignedInUser,useDatabase);

      if (path === "/api/avatar") {
        return await handleSaveBodyColors(request, env);
      }

      if (path.startsWith("/api/games/")) {
        return await handleGameRatings(request, env, getSignedInUser, useDatabase);
      }

      if (path.replace(/\/+$/, '') === "/api/profile-song") {
        return await handleProfileSong(request, env, getSignedInUser, useDatabase);
      }

      if (path === "/api/members" || path.startsWith("/api/users/")) {
        return await handlePlayers(request, env, getSignedInUser, useDatabase);
      }

      if (path === "/api/db-status" && request.method === "GET") {
        if (!env.MONGODB_URI) {
          return json({ connected: false }, 500);
        }

        try {
          return await useDatabase(env, async database => {
            await database.command({ ping: 1 });
            return json({ connected: true });
          });
        } catch (error) {
          safeLogError(error);
          return json({ connected: false }, 503);
        }
      }

if (/^\/users\/[1-9][0-9]{0,14}\/?$/.test(path) && ["GET","HEAD"].includes(request.method)) {
  const playerId=Number(path.split('/')[2]);
  const visible=await useDatabase(env,db=>db.collection('users').findOne(
    {...publicMemberFilter(),playerId},{projection:{_id:1}}
  ));
  if(!visible)return redirect('/404');
  const page=await env.ASSETS.fetch(new Request(new URL("/users/", url), request));
  const responseHeaders=new Headers(page.headers);responseHeaders.set('Cache-Control','no-store');
  return new Response(request.method==='HEAD'?null:page.body,{status:page.status,headers:responseHeaders});
}
if(path==='/api'||path.startsWith('/api/'))return json({error:'API endpoint not found.',code:'API_NOT_FOUND'},404);
return await handlePageRequest(request, env);
    } catch (error) {
      safeLogError(error);

      if (isSignupPath(path)) {
        return signupClosedResponse(request,{unavailable:true,portable:env.PORTABLE_CLIENT});
      }

      if (path === "/login") {
        return redirect("/login?error=server_error");
      }

      if (path === "/api/me") {
        return json({ loggedIn: false }, 500);
      }

      if(['/api/catalog','/api/catalog/buy','/api/avatar/equip'].includes(path))return json({error:'Could not load or save accessories. Try again.'},503);

      if (path === "/api/avatar") {
        return json({ error: "Could not save. Try again." }, 500);
      }

      if (path === "/api/members" || path.startsWith("/api/users/")) {
        return json({ error: "Could not load players. Try again." }, 500);
      }

      if (path === "/api/multiplayer-ticket") {
        return json({ error: "Could not connect to multiplayer." }, 503);
      }

      if(path==='/api'||path.startsWith('/api/'))return json({error:'The server could not complete this request. Please retry.',code:'API_UNAVAILABLE'},503);
      return new Response("Server error", { status: 500 });
    }
}
const MAIL_FLUSH_PATH='/api/internal/account-mail';
// A fresh request pool per deployment avoids retaining older asset/service
// bindings. Account data and pending mail live in the shared Mongo database.
const apiBackendName=env=>'epikblox-api-'+(env.CF_VERSION_METADATA?.id||'request-v3');
const worker={async fetch(request,env,context){
 const signupURL=new URL(request.url),signupPath=canonicalSignupPath(signupURL.pathname);
 if(signupPath&&signupPath!==signupURL.pathname){
  env={...env,[TRUSTED_NETWORK_KEY]:await networkKey(request,env)};
  signupURL.pathname=signupPath;request=new Request(signupURL,request);
 }
 const retired=retiredPage(request);if(retired)return retired;
 if(!env[UI_RESOLVED]){
  const current=currentSiteRedirect(request);if(current)return current;
  // Form submissions keep their method/body and the existing authorization.
  const target=currentSiteURL(request);
  if(target){
   env={...env,[TRUSTED_NETWORK_KEY]:await networkKey(request,env)};
   request=new Request(new URL(target,request.url),request);
  }
 }
 const newPage=await handleNewPageRequest(request,env,context,(original,bindings,scope)=>worker.fetch(original,{...bindings,[UI_RESOLVED]:true},scope));
 if(newPage)return newPage;
 if(/^\/download\/Epikblox(?:-[a-f0-9]{64})?\.exe$/.test(new URL(request.url).pathname))return handleWindowsDownload(request,env);
 // Only the scheduled handler may reach the private mail dispatcher.
 if(new URL(request.url).pathname.replace(/\/$/,'')===MAIL_FLUSH_PATH)return json({error:'Not found.'},404);
 // Keep the edge handler small: the database driver, password checks, uploads
 // and Build serialization run with the Durable Object's CPU allowance.
 if(env.API_BACKEND&&typeof env.USE_DATABASE!=='function'){
  const path=new URL(request.url).pathname;
  const light=new Set(['/api/game-transport','/api/game-transport/','/api/games/live','/api/games/servers','/api/portable-bridge']);
  if(!light.has(path)&&(path.startsWith('/api/')||isSignupPath(path)||!['GET','HEAD'].includes(request.method)||assetPagePath(path)||buildPath(path)||/^\/(?:inventory|create|admin|banned|users|play)(?:\/|$)/i.test(path)||/^\/games\/(?:community\/|[1-9][0-9]*)/.test(path))){
   const headers=new Headers(request.headers);
   // Never accept a browser's claimed network hash. Derive it from trusted
   // Cloudflare metadata before crossing the private service binding.
   headers.delete('X-Epik-Network-Key');
   const key=await networkKey(request,env);
   if(key)headers.set('X-Epik-Network-Key',key);
   try{return await env.API_BACKEND.get(env.API_BACKEND.idFromName(path==='/api/game-screen93'?'epikblox-screen98':apiBackendName(env))).fetch(new Request(request,{headers}));}
   catch(error){safeLogError(error);return isSignupPath(path)?signupClosedResponse(request,{unavailable:true,portable:env.PORTABLE_CLIENT}):json({error:'The server is temporarily unavailable. Please retry.',code:'API_UNAVAILABLE'},503);}
  }
 }
 const scope={client:null,promise:null,runtimeRead:readOnlyRuntimeRequest(request)};
 try{return await dispatch(request,{...env,[REQUEST_DATABASE]:scope},typeof env.USE_DATABASE==='function'?context:undefined);}
 finally{await scope.client?.close().catch(()=>{});}
},async scheduled(_event,env){
 if(!env.API_BACKEND)return;
 const body='{}',headers=await signModerationRequest(env.MULTIPLAYER_SECRET,body,'account-mail');
 const response=await env.API_BACKEND.get(env.API_BACKEND.idFromName(apiBackendName(env))).fetch(new Request('https://epikblox-api.internal'+MAIL_FLUSH_PATH,{method:'POST',headers,body}));
 if(!response.ok)throw Error('Account email retry could not run.');
}};
// The namespace is private to this Worker; accounts remain in MongoDB.
export class EpikApi {
 constructor(state,env){this.env=env;this.state=state;this.database=new DatabasePool(env,state);this.screen93=new ScreenEffectStore93(state.storage);}
 async fetch(request){
  if(new URL(request.url).pathname===MAIL_FLUSH_PATH){
   if(request.method!=='POST')return json({error:'Forbidden.'},403);
   const body=await request.text();
   if(body!=='{}'||!await verifyModerationRequest(this.env.MULTIPLAYER_SECRET,body,request.headers,'account-mail'))return json({error:'Forbidden.'},403);
   return json(await flushAccountEmails(this.env,typeof this.env.USE_DATABASE==='function'?(_,callback)=>this.env.USE_DATABASE(callback):(_,callback)=>this.database.use(callback)));
  }
  return worker.fetch(request,{...this.env,API_BACKEND:undefined,[SCREEN_EFFECTS93]:this.screen93,
   [UI_RESOLVED]:true,
   [TRUSTED_NETWORK_KEY]:request.headers.get('X-Epik-Network-Key')||null,
   USE_DATABASE:typeof this.env.USE_DATABASE==='function'?this.env.USE_DATABASE:callback=>this.database.use(callback)
  },this.state);
 }
 async alarm(){await this.database.alarm();}
}
export default worker;


