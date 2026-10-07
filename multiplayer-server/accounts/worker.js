import {materialIds,canChooseMaterial,materialFor} from '../avatar-materials.js';
import { handleForums } from "./forums.js";
import { handleMultiplayerTicket } from "./multiplayer.js";
import { handlePageRequest } from "./not-found.js";
import { handlePortableRequest } from "./portable-api.js";
import { handlePortableBridge } from "./portable-bridge.js";

import {validAlphaKey} from '../../src/alpha-key.js';
import {consumeLoginAttempt,throttledLogin} from '../../src/login-throttle.js';
const SESSION_COOKIE = "__Host-epikblox_session";
const SESSION_LENGTH_SECONDS = 60 * 60 * 24 * 7;
const PASSWORD_ITERATIONS = 100000;
const PROTECTED_PAGES = new Set(["/", "/index.html", "/games", "/games.html"]);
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

function createSessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LENGTH_SECONDS}`;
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

async function useDatabase(env, callback) {
  return env.USE_DATABASE(callback);
}

async function ensureIndexes(database) {
  await Promise.all([
    database.collection('loginAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_login_attempts'}),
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
  ]);
}

async function createSession(database, userId) {
  const token = createRandomToken();
  const tokenHash = await hashSessionToken(token);
  const now = new Date();

  await database.collection("sessions").insertOne({
    tokenHash,
    userId,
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

  const form = await request.formData();
  const username = String(form.get("characterName") ?? "").trim();
  const usernameKey = username.toLowerCase();
  const password = String(form.get("password") ?? "");
  const alphaKey = String(form.get("alphaKey") ?? "");

  if (!await validAlphaKey(alphaKey,env)) {
    return redirect("/signup?error=wrong_key");
  }

  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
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
      result = await users.insertOne({
        username,
        usernameKey,
        password: passwordRecord,
        data: {
          bobux: 0,
          isAlphaUser: true,
          joinedAt: now
        },
        createdAt: now,
        updatedAt: now
      });
    } catch (error) {
      if (error?.code === 11000) {
        return redirect("/signup?error=name_taken");
      }

      throw error;
    }

    const token = await createSession(database, result.insertedId);

    return redirect("/", createSessionCookie(token));
  });
}

async function handleLogin(request, env) {
  if (!requestIsSameOrigin(request)) {
    return new Response("Forbidden", { status: 403 });
  }

  const form = await request.formData();

  const username = String(
    form.get("characterName") ?? form.get("username") ?? ""
  ).trim();

  const password = String(form.get("password") ?? "");

  if (!/^[A-Za-z0-9_]{3,20}$/.test(username) || !password || password.length>128) {
    return redirect("/login?error=invalid_login");
  }

  return useDatabase(env, async database => {
    await ensureIndexes(database);

    const attempt=await consumeLoginAttempt(database,request,env,username);
    if(!attempt.allowed)return throttledLogin(attempt.retryAfter);

    const user = await database.collection("users").findOne({
      usernameKey: username.toLowerCase()
    });

    if (!user || !await verifyPassword(password, user.password)) {
      return redirect("/login?error=invalid_login");
    }

    const token = await createSession(database, user._id);

    return redirect("/", createSessionCookie(token));
  });
}

async function getSignedInUser(request, env) {
  const token = readCookie(request, SESSION_COOKIE);

  if (!token) return null;

  const tokenHash = await hashSessionToken(token);

  return useDatabase(env, async database => {
    const session = await database.collection("sessions").findOne({
      tokenHash,
      expiresAt: { $gt: new Date() }
    });

    if (!session) return null;

    return await database.collection("users").findOne(
      { _id: session.userId },
      {
        projection: {
          username: 1,
          data: 1
        }
      }
    ) ?? null;
  });
}

async function handleCurrentUser(request, env) {
  const user = await getSignedInUser(request, env);

  if (!user) {
    return json({ loggedIn: false });
  }

  return json({
    loggedIn: true,
    username: user.username,
    data: user.data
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
    Object.keys(body).some(key => !["colors","material"].includes(key)) ||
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

async function handleMembers(request, env) {
  if (request.method !== "GET") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "GET" }
    });
  }

  const after = new URL(request.url).searchParams.get("after") || "";

  if (after && !/^[a-z0-9_]{3,20}$/.test(after)) {
    return json({ error: "Invalid member cursor." }, 400);
  }

  try {
    if (!await getSignedInUser(request, env)) {
      return json({ error: "Please log in." }, 401);
    }

    return await useDatabase(env, async database => {
      const users = await database.collection("users").find(
        after ? { usernameKey: { $gt: after } } : {},
        {
          projection: {
            _id: 0,
            username: 1,
            usernameKey: 1,
            createdAt: 1,
            "data.joinedAt": 1,
            "data.bodyColors": 1,
            "data.avatarMaterial": 1
          }
        }
      ).sort({ usernameKey: 1 }).limit(13).toArray();

      const parts = [
        "head",
        "torso",
        "leftarm",
        "rightarm",
        "leftleg",
        "rightleg"
      ];

      return json({
        members: users.slice(0, 12).map(user => ({
          username: user.username,
          material: materialFor(user.username, user.data?.avatarMaterial),
          joinedAt: user.data?.joinedAt ?? user.createdAt ?? null,
          bodyColors: Object.fromEntries(
            Object.entries(user.data?.bodyColors || {}).filter(
              ([part, color]) =>
                parts.includes(part) &&
                typeof color === "string" &&
                /^#[0-9a-f]{6}$/i.test(color)
            )
          )
        })),
        nextCursor: users.length > 12 ? users[11].usernameKey : null
      });
    });
  } catch (error) {
    safeLogError(error);

    if (error?.code === "DATABASE_UNAVAILABLE") {
      return json({error: "Render could not reach MongoDB. Please try again.", code: error.code}, 503);
    }

    return json({
      error: "Could not load members. Please try again."
    }, 500);
  }
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/portable-bridge") return handlePortableBridge(request);

    if (path === "/api/portable") {
      return handlePortableRequest(request, internal => worker.fetch(internal, {
        ...env, PORTABLE_CLIENT: true
      }));
    }

    if (!env.DATABASE_CONFIGURED && (
      path.startsWith("/api/") ||
      (["/signup", "/login", "/logout"].includes(path) && request.method === "POST")
    )) {
      return json({error: "The Render account server needs its MONGODB_URI environment variable configured.",
        code: "DATABASE_NOT_CONFIGURED"}, 503);
    }

    try {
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

      if (path === "/signup" && request.method === "POST") {
        return await handleSignup(request, env);
      }

      if (path === "/login" && request.method === "POST") {
        return await handleLogin(request, env);
      }

      if (path === "/logout" && request.method === "POST") {
        return await handleLogout(request, env);
      }

      if (path === "/api/multiplayer-ticket") {
        return await handleMultiplayerTicket(request, env, getSignedInUser);
      }

      if (path === "/api/me" && request.method === "GET") {
        return await handleCurrentUser(request, env);
      }

      if (path === "/api/avatar") {
        return await handleSaveBodyColors(request, env);
      }

      if (path === "/api/members") {
        return await handleMembers(request, env);
      }

      if (path === "/api/db-status" && request.method === "GET") {
        if (!env.DATABASE_CONFIGURED) {
          return json({ connected: false, code: "DATABASE_NOT_CONFIGURED" }, 503);
        }

        try {
          return await useDatabase(env, async database => {
            await database.command({ ping: 1 });
            return json({ connected: true });
          });
        } catch (error) {
          safeLogError(error);
          return json({ connected: false, code: "DATABASE_UNAVAILABLE", error: "Render could not reach MongoDB." }, 503);
        }
      }

      if (path === "/api/forums" || path.startsWith("/api/forums/")) {
  return await handleForums(request, env, getSignedInUser, useDatabase);
}

return await handlePageRequest(request, env);
    } catch (error) {
      safeLogError(error);

      if (error?.code === "DATABASE_UNAVAILABLE") {
        return json({error: "Render could not reach MongoDB. Check the database configuration and network access.", code: error.code}, 503);
      }

      if (path === "/signup") {
        return redirect("/signup?error=server_error");
      }

      if (path === "/login") {
        return redirect("/login?error=server_error");
      }

      if (path === "/api/me") {
        return json({ loggedIn: false }, 500);
      }

      if (path === "/api/avatar") {
        return json({ error: "Could not save. Try again." }, 500);
      }

      if (path === "/api/members") {
        return json({ error: "Could not load members. Try again." }, 500);
      }

      if (path === "/api/multiplayer-ticket") {
        return json({ error: "Could not connect to multiplayer." }, 503);
      }

      return new Response("Server error", { status: 500 });
    }
  }
};

export default worker;
