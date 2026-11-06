// /new/home.js
import { attachPresence } from "/presence-badge.js";
import { getSession } from "/new/client/site.js?v=build-59";
import { paintAvatar, queueAvatarPortrait, cancelAvatarPreview } from "/avatars.js?v=build-59";
import { watchGameActivity } from "/game-activity.js";
import { readJSONResponse } from "/json-response.js";
var byId = (id) => document.getElementById(id);
var status = byId("new-account-status");
var disposed = false;
var accountPending = false;
var accountReady = false;
var stopActivity = () => {
};
var requests = /* @__PURE__ */ new Set();
var safePath = (value) => typeof value === "string" && /^\/(?!\/)/.test(value) && !/[\\\u0000-\u0020\u007f]/.test(value) ? value : null;
var playerPath = (player) => Number.isSafeInteger(player?.playerId) && player.playerId > 0 ? "/users/" + player.playerId : "/members";
var text = (tag, value, cls) => {
  const n = document.createElement(tag);
  n.textContent = value;
  if (cls) n.className = cls;
  return n;
};
async function json(path) {
  const controller = new AbortController();
  requests.add(controller);
  const timer = setTimeout(() => controller.abort(), 1e4);
  try {
    const response = await fetch(path, { cache: "no-store", credentials: "same-origin", signal: controller.signal });
    const data = await readJSONResponse(response);
    if (!response.ok) throw Error(data.error || "This section could not load.");
    if (disposed) throw Error("Page closed.");
    return data;
  } finally {
    clearTimeout(timer);
    requests.delete(controller);
  }
}
function message(list, label, retry) {
  const li = text("li", label, "container-empty");
  if (retry) {
    const button = text("button", "Retry", "btn-secondary-xs");
    button.type = "button";
    button.addEventListener("click", retry, { once: true });
    li.append(" ", button);
  }
  list.replaceChildren(li);
}
function renderUser(user) {
  const greeting = byId("new-greeting");
  greeting.textContent = "Hello, " + user.username + "!";
  greeting.href = playerPath(user);
  document.querySelectorAll("[data-new-profile]").forEach((n) => n.href = playerPath(user));
  status.replaceChildren("Play games, build and make friends.");
  const data = user.data || {};
  paintAvatar(byId("home-avatar-thumb"), data.bodyColors, user.username, data.avatarMaterial, data.equippedItems || [], data.face, "headshot");
}
async function loadFriends() {
  const list = byId("new-friends");
  for (const img of list.querySelectorAll("img")) cancelAvatarPreview(img);
  message(list, "Loading friends\u2026");
  try {
    const data = await json("/api/friends?limit=8&status=accepted");
    const friends = (Array.isArray(data.items) ? data.items : []).filter((row) => row.relationship === "friends" && typeof row.player?.username === "string");
    for (const img of list.querySelectorAll("img")) cancelAvatarPreview(img);
    if (!friends.length) {
      message(list, "You have no friends on this page yet. Open Friends to find people.");
      return;
    }
    list.replaceChildren();
    byId("new-friends-heading").textContent = "Friends";
    for (const row of friends.slice(0, 8)) {
      const player = row.player, card = byId("new-friend-template").content.firstElementChild.cloneNode(true);
      const link = card.querySelector("a");
      link.href = playerPath(player);
      link.title = player.username;
      card.querySelector(".friend-name").textContent = player.username;
      const image = card.querySelector("img");
      image.alt = player.username + "'s headshot";
      list.append(card);
      attachPresence(card.querySelector(".friend-avatar"), player);
      queueAvatarPortrait(image, player.bodyColors, player.username, player.material, player.equippedItems || [], player.face, "headshot");
    }
  } catch {
    if (!disposed) message(list, "Friends could not load.", loadFriends);
  }
}
async function loadCommunity() {
  const list = byId("new-community-games");
  try {
    const data = await json("/api/community-games");
    const games = (Array.isArray(data.games) ? data.games : []).filter((g) => typeof g.name === "string" && safePath(g.url) && safePath(g.thumbnail)).slice(0, 6);
    if (!games.length) {
      message(list, "No community games are available yet.");
      return;
    }
    list.replaceChildren();
    for (const game of games) {
      const card = byId("new-game-template").content.firstElementChild.cloneNode(true);
      card.querySelector(".game-card-link").href = game.url;
      const image = card.querySelector(".game-card-thumb");
      image.src = game.thumbnail;
      image.alt = game.name + " map";
      image.width = 161;
      image.height = 161;
      image.loading = "lazy";
      image.decoding = "async";
      const name = card.querySelector(".game-card-name");
      name.textContent = game.name;
      name.title = game.name;
      const count = card.querySelector(".game-card-name-secondary");
      count.dataset.playerCount = game.ratingId;
      count.textContent = "Player count unavailable";
      card.querySelector(".game-card-vote").remove();
      card.querySelector(".game-card-footer").textContent = typeof game.creator === "string" ? "By " + game.creator : "EpikBlox";
      card.querySelector(".game-card-container").append(text("span", "View game \xB7 Play in the app", "new-community-note"));
      list.append(card);
    }
  } catch {
    if (!disposed) message(list, "Community games could not load.", loadCommunity);
  }
}
async function loadRatings() {
  try {
    const data = await json("/api/games/ratings");
    for (const rating of Array.isArray(data.games) ? data.games : []) {
      if (typeof rating.id !== "string") continue;
      for (const node of document.querySelectorAll("[data-new-rating]")) {
        if (node.dataset.newRating !== rating.id) continue;
        const up = Number.isSafeInteger(rating.likes) && rating.likes >= 0 ? rating.likes : 0;
        const down = Number.isSafeInteger(rating.dislikes) && rating.dislikes >= 0 ? rating.dislikes : 0;
        node.dataset.ratingState = up + down ? "rated" : "empty";
        node.setAttribute("aria-label", up + " likes, " + down + " dislikes");
        node.querySelector(".vote-percentage").style.width = (up + down ? 100 * up / (up + down) : 0) + "%";
        node.querySelector(".vote-up-count").textContent = String(up);
        node.querySelector(".vote-down-count").textContent = String(down);
      }
    }
  } catch {
  }
}
async function account() {
  if (disposed || accountPending) return;
  accountPending = true;
  try {
    const user = await getSession();
    if (disposed) return;
    if (user?.loggedIn !== true) {
      location.replace("/login");
      return;
    }
    renderUser(user);
    if (!accountReady) {
      accountReady = true;
      void loadFriends();
      void loadCommunity();
      void loadRatings();
      if (typeof EventSource === "function") stopActivity = watchGameActivity();
    }
  } catch {
    if (disposed) return;
    const button = text("button", "Retry account", "btn-secondary-xs");
    button.type = "button";
    button.addEventListener("click", account, { once: true });
    status.replaceChildren("Your account could not load. ", button);
  } finally {
    accountPending = false;
  }
}
void account();
addEventListener("pagehide", () => {
  disposed = true;
  stopActivity();
  for (const request of requests) request.abort();
  for (const image of document.querySelectorAll("#HomeContainer img")) cancelAvatarPreview(image);
}, { once: true });
