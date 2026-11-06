// multiplayer-server/forum-filter.js
var terms = [
  "fuck",
  "fucker",
  "fucking",
  "motherfucker",
  "motherfucking",
  "shit",
  "shitty",
  "bullshit",
  "bitch",
  "bitches",
  "bastard",
  "asshole",
  "arsehole",
  "dick",
  "dickhead",
  "cock",
  "cocksucker",
  "cunt",
  "pussy",
  "porn",
  "porno",
  "pornography",
  "hentai",
  "blowjob",
  "handjob",
  "cum",
  "nigger",
  "nigga",
  "faggot",
  "fag",
  "retard",
  "retarded",
  "kys",
  "kill yourself",
  "ass",
  "wtf",
  "stfu",
  "sex",
  "sexy",
  "fuckyou",
  "fuckoff",
  "shithead",
  "dipshit",
  "dumbass",
  "badass",
  "faggot",
  "fagot",
  "fukc",
  "milf",
  "wigger",
  "blowjob",
  "pornhub.com",
  "beeg",
  "reddit",
  "redgifs",
  "discord",
  "chigga",
  "finger",
  "orgasm",
  "orgie",
  "vore",
  "cp",
  "hard candy",
  "doggystyle",
  "2girls1cup",
  "twogirlsonecup",
  "two girls one cup",
  "2 girls 1 cup",
  "vorn",
  "dominantdick",
  "dih",
  "sounding"
  // This is the worst thing ive ever even heard of, its so bad not even I want to search it up, please PLEASE stay away from this type of stuff.
  // Genuinly do not search some of this stuff up, im not joking, some of this could destroy your brain.
];
var safeWords = new Set("as classic classics classical class classes classroom classrooms classify classification grass grasses grassy glass glasses glassy pass passes passed passing passage passages passenger passengers password passwords assassin assassins assassination assess assessed assesses assessing assessment assessments asset assets assign assigned assigns assigning assignment assignments assist assists assisted assisting assistance assistant assistants associate associates associated association associations assemble assembled assembling assembly assume assumes assumed assuming assumption assumptions assure assured assurance mass masses massive bass brass compass compassions compassion compassionate embarrass embarrassed embarrassing embarrassment hassle hassles embassy ambassador ambassadors Scunthorpe document documents documented documentation documentary cumulative accumulate accumulated accumulation cucumber cucumbers circumstance circumstances succumb success successful successor succession suspect suspects suspension sexagenarian sextant Sussex Essex Middlesex cocktail cocktails peacock peacocks cockatoo shuttlecock shuttlecocks shirt shirts tshirt tshirts shift shifts shifted shifting shifter shifters britches count counts counted counting counter counters country countries county counties account accounts accounted accounting accountant accountants push pushes pushed pushing boxes fixes axes taxes indexes prefixes suffixes complexes mixes faxes foxes hoaxes waxes lagging flagging dragging bragging bagging nagging sagging wagging tagging zigzagging vacuum vacuums vacuumed vacuuming circumstantial circumference circumvention succumbed succumbing cockpits cockpit".toLowerCase().split(/\s+/));
var reverse = (word) => [...word].reverse().join("");
var variants = (words) => new Set(words.flatMap((word) => [word.replace(/ /g, ""), reverse(word).replace(/ /g, ""), word.split(" ").map(reverse).join("")]));
var key = (letter) => /[il1]/.test(letter) ? "i" : letter;
function groupsFor(word) {
  const groups = [];
  for (const c of word) {
    const k = key(c), last = groups.at(-1);
    if (last?.key === k) last.count++;
    else groups.push({ key: k, count: 1 });
  }
  return { spelling: groups.map((g) => g.key).join(""), counts: groups.map((g) => g.count) };
}
var patterns = [...variants(terms)].map(groupsFor);
var noisyPatterns = [...variants(["fuck", "shit", "bitch", "cunt", "nigger", "nigga", "faggot"])].map((word) => {
  const groups = groupsFor(word);
  return [...groups.spelling].map((c, i) => c + "{" + groups.counts[i] + ",}").join("[a-z0-9]?");
}).map((pattern) => new RegExp(pattern, "g"));

// src/username-policy.js
var botNamePattern = /bot|^(?:user|bought)[0-9]+$/i;
var botNameBan = Object.freeze({ reason: "Bot account", note: "This username matches the bot account rule.", issuedAt: /* @__PURE__ */ new Date("2026-10-05T00:00:00Z"), expiresAt: null, policy: "bot-name" });

// epikblox-blank/public/avatar-materials.js
var materialChoices = [
  { id: "normal", label: "Normal", repeat: 0.25, shininess: 9, specular: 0.4 },
  { id: "diamondplate", label: "Diamond Plate", color: "#929292", repeat: 0.25, shininess: 160, specular: 0.9 },
  { id: "wood", label: "Wood", color: "#b99264", repeat: 0.25, shininess: 32, specular: 0.25 },
  { id: "slate", label: "Slate", color: "#8b9299", repeat: 0.25, shininess: 20, specular: 0.14 },
  { id: "concrete", label: "Concrete", color: "#b8b8b0", repeat: 0.25, shininess: 22, specular: 0.07 },
  { id: "aluminum", label: "Aluminum", color: "#b9bdc2", repeat: 0.25, shininess: 240, specular: 0.94 },
  { id: "ice", label: "Ice", color: "#a4ccde", repeat: 0.25, shininess: 190, specular: 1 },
  { id: "grass", label: "Grass", color: "#60924a", repeat: 0.25, shininess: 18, specular: 0.17 },
  { id: "sand", label: "Sand", color: "#d7c59a", repeat: 0.125, shininess: 3, specular: 0.04 },
  { id: "water", label: "Water (2013)", color: "#167bac", repeat: 0.05, shininess: 160, specular: 0.85 }
];
var materialIds = materialChoices.map((material) => material.id);

// src/players.js
var publicMemberFilter = (now = /* @__PURE__ */ new Date()) => ({ $and: [{ $or: [{ username: { $not: botNamePattern } }, { "moderation.botNameApproved": true }] }], $or: [
  { "moderation.ban": null },
  { "moderation.ban.expiresAt": { $lte: now } }
] });

// epikblox-blank/public/game-definitions.js
var GAMES = Object.freeze({
  crossroads: { name: "Crossroads", map: "/map.json?v=5", play: "/play/test/", tools: [1, 2, 3, 4] },
  doomspire: { name: "DoomSpire and Towers", map: "/maps/doomspire.json", play: "/play/doomspire/", tools: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
  fencing: { name: "Fencing", map: "/maps/fencing.json", play: "/play/fencing/", tools: [2] },
  "midnight-sword-fight": { name: "Midnight Sword Fight", map: "/maps/midnight-sword-fight.json", play: "/play/midnight-sword-fight/", tools: [2] },
  "speeding-wall": { name: "Be Crushed by a Speeding Wall!", map: "/maps/speeding-wall.json", play: "/play/speeding-wall/", tools: [] },
  "moon-falling": { name: "OH NOES! The moon is falling!", map: "/maps/moon-falling.json", play: "/play/moon-falling/", tools: [] },
  "terrian-test": { name: "Terrian Test", map: "/maps/terrian-test.json", play: "/play/terrian-test/", tools: [] },
  "teapots-of-doom": { name: "Dodge The Teapots of Doom", map: "/maps/teapots-of-doom.json", play: "/play/teapots-of-doom/", tools: [] }
});

// src/place-ids.js
var placeSlug = (name) => String(name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "game";

// src/search125.js
var SEARCH_PAGE_SIZE = 24;
var count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
var escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var compareGames125 = (a, b) => count(b.visits) - count(a.visits) || count(b.plays) - count(a.plays) || compareText(a.name.toLowerCase(), b.name.toLowerCase()) || compareText(a.key, b.key);
var reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
function searchInput125(request) {
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") || "").trim();
  if (q.length > 80) throw Error("Search must be 80 characters or fewer.");
  const page = (key2) => {
    const raw = params.get(key2) || "1";
    if (!/^[1-9][0-9]{0,3}$/.test(raw) || Number(raw) > 1e3) throw Error("Invalid results page.");
    return Number(raw);
  };
  return { q, playersPage: page("playersPage"), gamesPage: page("gamesPage") };
}
function playerPipeline125(q, page) {
  return [
    { $match: { ...publicMemberFilter(), playerId: { $type: "number", $gt: 0 }, usernameKey: { $regex: escapeRegex(q.toLowerCase()) } } },
    { $project: { _id: 0, username: 1, usernameKey: 1, playerId: 1 } },
    { $lookup: { from: "friendships", localField: "playerId", foreignField: "members", pipeline: [{ $match: { status: "accepted" } }, { $count: "count" }], as: "friendTotal" } },
    { $set: { friends: { $ifNull: [{ $arrayElemAt: ["$friendTotal.count", 0] }, 0] } } },
    { $sort: { friends: -1, usernameKey: 1, playerId: 1 } },
    { $facet: { rows: [{ $skip: (page - 1) * SEARCH_PAGE_SIZE }, { $limit: SEARCH_PAGE_SIZE }], total: [{ $count: "count" }] } }
  ];
}
function gamePipeline125(q, start, limit) {
  return [
    { $match: { placeId: { $type: "number", $gt: 0 }, name: { $regex: escapeRegex(q), $options: "i" } } },
    { $project: { _id: 0, placeId: 1, name: 1, revision: 1 } },
    { $set: { key: { $concat: ["community-", { $toString: "$placeId" }] }, sortName: { $toLower: "$name" } } },
    { $lookup: { from: "gameStats", localField: "key", foreignField: "_id", as: "activity" } },
    { $set: { visits: { $ifNull: [{ $arrayElemAt: ["$activity.visits", 0] }, 0] }, plays: { $ifNull: [{ $arrayElemAt: ["$activity.plays", 0] }, 0] } } },
    { $sort: { visits: -1, plays: -1, sortName: 1, key: 1 } },
    { $facet: { rows: [{ $skip: start }, { $limit: limit }], total: [{ $count: "count" }] } }
  ];
}
function mergeGamePage125(official, community, page) {
  const offset = (page - 1) * SEARCH_PAGE_SIZE;
  const start = Math.max(0, offset - official.length);
  return [...official, ...community].sort(compareGames125).slice(offset - start, offset - start + SEARCH_PAGE_SIZE);
}
async function search125(request, useDatabase) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  let input;
  try {
    input = searchInput125(request);
  } catch (error) {
    return reply({ error: error.message }, 400);
  }
  const { q, playersPage, gamesPage } = input;
  const empty = { players: [], games: [], playersTotal: 0, gamesTotal: 0, playersPage, gamesPage, pageSize: SEARCH_PAGE_SIZE };
  if (q.length < 2) return reply({ ...empty, q });
  try {
    return await useDatabase(async (db) => {
      const official = Object.entries(GAMES).filter(([, game]) => game.name.toLowerCase().includes(q.toLowerCase())).map(([key2, game]) => ({ key: key2, name: game.name, url: "/new/games/" + key2, thumbnail: "/assets/places/" + key2 + ".png?v=2" }));
      const offset = (gamesPage - 1) * SEARCH_PAGE_SIZE, start = Math.max(0, offset - official.length);
      const [players, community, activity] = await Promise.all([
        /^[a-z0-9_]{2,20}$/i.test(q) ? db.collection("users").aggregate(playerPipeline125(q, playersPage), { maxTimeMS: 5e3 }).toArray() : Promise.resolve([{ rows: [], total: [] }]),
        db.collection("publishedGames").aggregate(gamePipeline125(q, start, SEARCH_PAGE_SIZE + official.length), { maxTimeMS: 5e3 }).toArray(),
        official.length ? db.collection("gameStats").find({ _id: { $in: official.map((game) => game.key) } }, { projection: { visits: 1, plays: 1 }, maxTimeMS: 5e3 }).toArray() : Promise.resolve([])
      ]);
      const stats = new Map(activity.map((row) => [row._id, row]));
      const games = mergeGamePage125(official.map((game) => ({ ...game, visits: count(stats.get(game.key)?.visits), plays: count(stats.get(game.key)?.plays) })), (community[0]?.rows || []).map((game) => ({ key: game.key, name: game.name, visits: count(game.visits), plays: count(game.plays), url: "/new/games/" + game.placeId + "/" + placeSlug(game.name), thumbnail: "/api/community-games/" + game.placeId + "/thumbnail?camera=3&revision=" + (game.revision || 1) })), gamesPage);
      return reply({ ...empty, q, games, players: (players[0]?.rows || []).map((player) => ({ playerId: player.playerId, username: player.username, friends: count(player.friends), url: "/new/users/" + player.playerId, headshot: "/api/avatar-image?user=" + encodeURIComponent(player.username) + "&view=headshot&format=png" })), playersTotal: count(players[0]?.total?.[0]?.count), gamesTotal: count(community[0]?.total?.[0]?.count) + official.length, order: { players: "friends", games: "visits" } });
    });
  } catch {
    return reply({ error: "Search is temporarily unavailable. Please try again." }, 503);
  }
}
export {
  SEARCH_PAGE_SIZE,
  compareGames125,
  gamePipeline125,
  mergeGamePage125,
  playerPipeline125,
  search125,
  searchInput125
};
