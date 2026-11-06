// /pages/game.js
import { readJSONResponse } from "/json-response.js";
import { watchGameActivity } from "/game-activity.js?v=1";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var stopActivity = watchGameActivity();
addEventListener("pagehide", stopActivity, { once: true });
var panel = document.getElementById("game-rating");
var game = panel.dataset.game;
var like = document.getElementById("like");
var dislike = document.getElementById("dislike");
var remove = document.getElementById("remove-vote");
var retry = document.getElementById("rating-retry");
var status = document.getElementById("rating-status");
var busy = false;
var loaded = false;
var canVote = false;
function controls() {
  for (const button of [like, dislike, remove]) button.disabled = busy || !loaded || !canVote;
  retry.disabled = busy;
}
function show(data) {
  loaded = true;
  canVote = data.canVote;
  document.getElementById("rating-score").textContent = data.score === null ? "Not rated yet" : Math.round(data.likes / Math.max(1, data.total) * 100) + "% positive";
  document.getElementById("like-count").textContent = String(data.likes);
  document.getElementById("dislike-count").textContent = String(data.dislikes);
  document.getElementById("vote-count").textContent = data.total + " " + (data.total === 1 ? "vote" : "votes");
  like.setAttribute("aria-pressed", String(data.myVote === 1));
  dislike.setAttribute("aria-pressed", String(data.myVote === -1));
  remove.hidden = !data.myVote;
  document.getElementById("rating-login").hidden = canVote;
  const faces = document.getElementById("rating-faces");
  faces.replaceChildren();
  faces.className = "rating-distribution";
  faces.setAttribute("aria-hidden", "true");
  const positive = document.createElement("span");
  positive.style.width = (data.total ? data.likes / data.total * 100 : 0) + "%";
  faces.append(positive);
  faces.dataset.empty = String(!data.total);
  retry.hidden = true;
}
async function request(vote) {
  if (busy) return;
  busy = true;
  controls();
  status.textContent = vote === void 0 ? "Loading ratings\u2026" : "Saving your vote\u2026";
  try {
    const response = await fetch("/api/games/" + game + "/rating", { cache: "no-store", signal: AbortSignal.timeout(2e4), ...vote === void 0 ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ vote }) } });
    const data = await readJSONResponse(response, "Game ratings");
    if (!response.ok) {
      if (response.status === 401) {
        canVote = false;
        document.getElementById("rating-login").hidden = false;
      }
      throw new Error(data.error || "Could not load ratings.");
    }
    show(data);
    status.textContent = vote === void 0 ? "" : vote === 0 ? "Your vote was removed." : "Your vote was saved.";
  } catch (error) {
    if (!loaded) document.getElementById("rating-score").textContent = "Rating unavailable";
    status.textContent = error.message || "Could not load ratings.";
    retry.hidden = false;
  } finally {
    busy = false;
    controls();
  }
}
like.onclick = () => request(1);
dislike.onclick = () => request(-1);
remove.onclick = () => request(0);
retry.onclick = () => request();
request();
