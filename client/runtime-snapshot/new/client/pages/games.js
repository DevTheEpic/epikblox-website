// /pages/games.js
import { communityGameCard } from "/new/client/pages/community-game-card.js";
import { watchGameActivity, renderRating } from "/game-activity.js?v=2";
import { browse } from "/new/client/pages/classic-browse.js?v=2";
import { rankedGameOrder, gamePage } from "/weighted-game-order.js?v=2";
import { reliableJSON } from "/reliable-json.js";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var list = document.getElementById("game-list");
var pager = document.getElementById("game-pages");
var cards = [...list.querySelectorAll(".Game")];
var modes = { Featured: "Featured Games", Name: "Games A\u2013Z" };
var layoutKey = "";
var gamesLoaded = false;
var ratingsById = /* @__PURE__ */ new Map();
var counts = /* @__PURE__ */ new Map();
var currentState;
var stopActivity = () => {
};
var idFor = (card) => card.querySelector("[data-rating-summary]")?.dataset.ratingSummary || card.dataset.name;
function render(state) {
  currentState = state;
  const matching = cards.filter((card) => card.dataset.name.toLowerCase().includes(state.q.trim().toLowerCase()) && (state.c === "all" || card.dataset.category === state.c));
  const ordered = rankedGameOrder(matching, (card) => ({ ...ratingsById.get(idFor(card)), id: idFor(card), name: card.dataset.name, online: counts.get(idFor(card)) || 0 }), { alphabetical: state.m === "Name" });
  const result = gamePage(ordered, state.page);
  if (gamesLoaded) state.page = String(result.page);
  const nextLayout = JSON.stringify([state.q, state.c, state.m, result.page, result.pages, result.total, result.items.map(idFor)]);
  if (nextLayout === layoutKey) return;
  layoutKey = nextLayout;
  const focused = document.activeElement;
  const visible = new Set(result.items);
  for (const card of cards) {
    card.hidden = !visible.has(card);
    for (const image of card.querySelectorAll("img")) image.loading = "lazy";
  }
  for (const [index, card] of result.items.entries()) {
    const position = [...list.children].filter((node) => !node.hidden)[index];
    if (position !== card) list.insertBefore(card, position || null);
  }
  if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  document.getElementById("games-heading").textContent = modes[state.m];
  document.getElementById("game-count").textContent = result.total + " " + (result.total === 1 ? "game" : "games");
  document.getElementById("empty").hidden = result.total > 0;
  pager.replaceChildren();
  pager.hidden = result.pages <= 1;
  const link = (text, page) => {
    const a = document.createElement("a"), params = new URLSearchParams(state);
    params.set("page", String(page));
    a.href = "/new" + __epikCopyPathname + "?" + params;
    a.textContent = text;
    if (page === result.page) a.setAttribute("aria-current", "page");
    a.addEventListener("click", (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      controls.setPage(page);
      document.getElementById("games-heading").scrollIntoView?.({ block: "start" });
    });
    pager.append(a);
  };
  if (result.page > 1) link("Previous", result.page - 1);
  const pages = /* @__PURE__ */ new Set([1, result.pages]);
  for (let p = Math.max(1, result.page - 2); p <= Math.min(result.pages, result.page + 2); p++) pages.add(p);
  let previous = 0;
  for (const p of [...pages].sort((a, b) => a - b)) {
    if (previous && p > previous + 1) pager.append(" \u2026 ");
    link(String(p), p);
    previous = p;
  }
  if (result.page < result.pages) link("Next", result.page + 1);
}
var controls = browse({ m: modes, c: { all: "All Games", battle: "Battle", explore: "Exploration" } }, render, {}, { pagination: true });
function activity() {
  stopActivity = watchGameActivity({ onCounts: (value) => {
    const changed = counts.size !== value.size || [...value].some(([id, count]) => counts.get(id) !== count);
    counts = value;
    if (changed) render(currentState);
  } });
}
activity();
addEventListener("pagehide", () => stopActivity(), { once: true });
function applyRatings() {
  for (const card of cards) {
    const node = card.querySelector("[data-rating-summary]"), rating = ratingsById.get(idFor(card));
    if (rating) renderRating(node, rating.score);
    else if (node) node.textContent = "Rating unavailable";
  }
}
async function ratings() {
  try {
    const data = await reliableJSON("/api/games/ratings");
    ratingsById = new Map(data.games.map((game) => [game.id, game]));
    applyRatings();
    render(currentState);
  } catch {
    for (const node of document.querySelectorAll("[data-rating-summary]")) node.textContent = "Rating unavailable";
  }
}
var initialRatings = ratings();
try {
  const { games } = await reliableJSON("/api/community-games");
  for (const game of games) {
    const card = communityGameCard(game);
    cards.push(card);
    list.append(card);
  }
  gamesLoaded = true;
  applyRatings();
  render(currentState);
} catch (error) {
  gamesLoaded = true;
  render(currentState);
  console.warn("Community games:", error.message);
}
