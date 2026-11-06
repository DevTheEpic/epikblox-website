// /admin.js
import { createReportQueue } from "/admin-reports.js?v=1";
import { createAppealQueue } from "/admin-appeals.js?v=1";
import { GAMES } from "/game-definitions.js?v=2";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var $ = (id) => document.getElementById(id);
var labels = { ban: "Ban accounts", unban: "Remove bans", kick: "Remove from game", history: "View history", faces: "Add faces", creations: "Moderate creations" };
var descriptions = { ban: "Suspend game access", unban: "Restore account access", kick: "End the current session", history: "Read the moderation log", faces: "Upload new avatar faces", creations: "Remove or restore songs and items" };
var actionLabels = { ban: "Ban", unban: "Unban", kick: "Game removal", permissions: "Permissions", creation: "Creation" };
var make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== void 0) node.textContent = text;
  return node;
};
var date = (value) => value ? new Date(value).toLocaleString() : "Permanent";
var appeals = async () => {
};
var reports = async () => {
};
var me;
var target;
var busy = false;
var searchRevision = 0;
var records = [];
var source = null;
var retry = null;
var disposed = false;
var refreshing = false;
var status = (message, error = false) => {
  $("status").textContent = message;
  $("status").className = "admin-notice" + (error ? " error" : message ? " success" : "");
};
async function api(path, body) {
  const response = await fetch("/api/admin/" + path, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {}, cache: "no-store", signal: AbortSignal.timeout(15e3), ...body ? { body: JSON.stringify(body) } : {} });
  const data = await response.json();
  if (data.banned) {
    location.replace("/banned");
    throw new Error("Account banned.");
  }
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function setBusy(value) {
  busy = value;
  document.querySelectorAll("#admin-main button,#admin-main input,#admin-main textarea,#admin-main select").forEach((node) => node.disabled = value);
}
function tags(permissions) {
  return permissions.map((value) => make("span", "", labels[value] || value));
}
function manageButton(user) {
  const button = make("button", "", "Manage");
  button.type = "button";
  button.setAttribute("aria-label", "Manage " + user.username);
  button.addEventListener("click", () => {
    if (!busy) {
      $("query").value = user.username;
      findAccount(user.playerId);
      selectPanel("accounts-section");
      $("accounts-section").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  return button;
}
async function summary() {
  const data = await api("summary");
  $("metric-users").textContent = data.totalUsers.toLocaleString();
  $("metric-bans").textContent = data.activeBans.toLocaleString();
  $("metric-actions").textContent = data.actionsToday === null ? "\u2014" : data.actionsToday.toLocaleString();
  $("actions-caption").textContent = data.actionsToday === null ? "History permission required" : "Moderation activity \xB7 UTC";
}
async function bans() {
  if ($("bans-section").hidden) return;
  const data = await api("bans");
  $("bans-count").textContent = data.total + " active";
  $("bans-message").textContent = data.total ? "Showing " + data.users.length + " of " + data.total + " active bans." : "No active bans.";
  $("bans").replaceChildren(...data.users.map((user) => {
    const row = make("tr"), name = make("td"), reason = make("td", "", user.ban.reason), until = make("td", "", date(user.ban.expiresAt)), action2 = make("td");
    name.append(make("strong", "", user.username), make("small", "", "Player #" + user.playerId));
    action2.append(manageButton(user));
    row.append(name, reason, until, action2);
    return row;
  }));
}
async function staff() {
  if (!me.owner) return;
  const data = await api("staff");
  $("staff-count").textContent = data.staff.length + " listed";
  $("staff").replaceChildren(...data.staff.map((user) => {
    const li = make("li"), heading = make("div", "staff-heading"), identity = make("div");
    identity.append(make("strong", "", user.username), make("small", "", "Player #" + user.playerId));
    const badge = make("span", "admin-badge " + (user.ban ? "badge-banned" : user.owner ? "badge-owner" : "badge-admin"), user.ban ? "Banned" : user.coOwner ? "Co-owner" : user.owner ? "Owner" : "Admin");
    heading.append(identity, badge);
    const permissions = make("div", "permission-tags");
    permissions.append(...tags(user.permissions));
    if (!user.permissions.length) permissions.append(make("span", "", "Access suspended"));
    li.append(heading, permissions);
    if (!user.owner) li.append(manageButton(user));
    return li;
  }));
}
async function faces() {
  if ($("faces-section").hidden) return;
  const response = await fetch("/api/faces", { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load faces.");
  $("faces-count").textContent = data.faces.length + " custom";
  $("faces-list").replaceChildren(...data.faces.map((face) => {
    const li = make("li"), image = new Image(48, 48);
    image.src = "/api/faces/" + encodeURIComponent(face.id) + "/image";
    image.alt = face.name;
    li.append(image, make("strong", "", face.name));
    return li;
  }));
}
var kindNames = { song: "Song", accessory: "Accessory", tshirt: "T-Shirt", shirt: "Shirt", pants: "Pants" };
async function creations() {
  if ($("creations-section").hidden) return;
  const params = new URLSearchParams({ kind: $("creations-kind").value, state: $("creations-state").value, q: $("creations-search").value.trim() });
  const data = await api("creations?" + params);
  $("creations-count").textContent = data.items.length + " shown";
  $("creations-message").textContent = data.items.length ? "Remove hides an item from the catalog and boombox. Delete removes it permanently." : "No creations match these filters.";
  $("creations-list").replaceChildren(...data.items.map((item) => {
    const li = make("li", "creation-row"), info = make("div", "creation-info"), media = make("div", "creation-media"), actions = make("div", "creation-actions");
    info.append(make("strong", "", item.name), make("small", "", kindNames[item.kind] + " \xB7 by " + item.creator + " \xB7 " + date(item.createdAt) + (item.artist ? " \xB7 " + item.artist : "")));
    if (item.removed) info.append(make("small", "creation-removed", "Removed: " + (item.reason || "No reason given")));
    if (item.kind === "song") {
      const audio = make("audio");
      audio.controls = true;
      audio.preload = "none";
      audio.src = "/api/admin/creations/file?kind=song&id=" + item.id;
      media.append(audio);
    } else if (item.kind !== "accessory") {
      const image = new Image();
      image.alt = item.name;
      image.loading = "lazy";
      image.src = "/api/admin/creations/file?kind=" + item.kind + "&id=" + item.id;
      media.append(image);
    }
    const button = (text, className, run) => {
      const node = make("button", className, text);
      node.type = "button";
      node.onclick = run;
      return node;
    };
    if (item.removed) actions.append(button("Restore", "btn-green", () => moderate(item, "restore")));
    else actions.append(button("Remove", "btn-gold", () => moderate(item, "remove")));
    actions.append(button("Delete", "btn-red", () => moderate(item, "delete")));
    li.append(info, media, actions);
    return li;
  }));
}
async function moderate(item, kind) {
  if (busy) return;
  let reason = "";
  if (kind === "remove") {
    reason = (prompt('Why is "' + item.name + '" being removed? This is saved in the moderation history.') || "").trim().slice(0, 160);
    if (!reason) return;
  } else if (!confirm((kind === "delete" ? 'Permanently delete "' : 'Restore "') + item.name + '"?')) return;
  setBusy(true);
  status("Saving\u2026");
  try {
    await api("creations", { action: kind, kind: item.kind, id: item.id, reason });
    await Promise.all([creations(), history()]);
    status('Updated "' + item.name + '".');
  } catch (error) {
    status(error.message, true);
  } finally {
    setBusy(false);
    $("refresh-dashboard").disabled = refreshing;
  }
}
function renderHistory() {
  const query = $("history-search").value.trim().toLowerCase(), filter = $("history-action").value;
  const filtered = records.filter((row) => (!filter || row.action === filter) && (!query || [row.actorName, row.targetName, row.reason, row.note].join(" ").toLowerCase().includes(query)));
  $("history-count").textContent = filtered.length + " shown from the latest " + records.length + " actions (up to 50).";
  $("history").replaceChildren(...filtered.map((row) => {
    const li = make("li"), stamp = make("div", "history-stamp"), body = make("div", "history-body");
    stamp.append(make("span", "admin-badge " + (row.action === "ban" ? "badge-banned" : row.action === "unban" ? "badge-active" : "badge-admin"), actionLabels[row.action] || row.action));
    const time = make("time", "", date(row.createdAt));
    time.dateTime = new Date(row.createdAt).toISOString();
    stamp.append(time);
    const title = make("p");
    title.append(make("strong", "", row.actorName), " \u2192 ", make("strong", "", row.targetName));
    body.append(title);
    if (row.reason) body.append(make("p", "", row.reason));
    if (row.note) body.append(make("p", "admin-help", row.note));
    if (row.action === "ban") body.append(make("p", "admin-help", "Ends: " + date(row.expiresAt)));
    if (row.permissions) body.append(make("p", "admin-help", row.permissions.length ? row.permissions.map((p) => labels[p] || p).join(" \xB7 ") : "Administrator access removed"));
    li.append(stamp, body);
    return li;
  }));
  if (!filtered.length) {
    const li = make("li", "history-empty", records.length ? "No actions match these filters." : "No moderation actions yet.");
    $("history").append(li);
  }
}
async function history() {
  if (!me.permissions.includes("history")) return;
  records = (await api("history")).records;
  renderHistory();
}
function preview() {
  $("preview-name").textContent = "Hello, " + (target?.username || "Player") + ".";
  $("preview-reason").textContent = "Reason: " + ($("reason").value.trim() || "Enter a reason above.");
  $("preview-note").textContent = $("note").value.trim() || "No additional note.";
  $("preview-duration").textContent = "Account access: " + (Number($("duration").value) ? "Suspended for " + $("duration").selectedOptions[0].textContent.toLowerCase() + "." : "Permanently banned.");
  $("note-count").textContent = $("note").value.length + " / 1000";
}
function show(user, { resetForms = true } = {}) {
  target = user;
  $("account-empty").hidden = true;
  $("account").hidden = false;
  $("account-name").textContent = user.username;
  $("account-number").textContent = "Player #" + user.playerId;
  const badge = $("account-badge");
  badge.textContent = user.ban ? "Banned" : user.coOwner ? "Co-owner" : user.owner ? "Owner" : user.permissions.length ? "Administrator" : "Active";
  badge.className = "admin-badge " + (user.ban ? "badge-banned" : user.owner ? "badge-owner" : user.permissions.length ? "badge-admin" : "badge-active");
  $("account-state").textContent = user.ban ? "Game access is blocked. This player is hidden from Members and public profiles." : "This account can access EpikBlox.";
  const self = user.username.toLowerCase() === me.username.toLowerCase();
  const protectedAccount = user.owner || self || !me.owner && user.permissions.length > 0;
  $("account-protected").hidden = !protectedAccount;
  $("account-protected").textContent = user.owner ? "The owner account is protected." : self ? "You cannot moderate your own account." : "Only an owner can moderate administrators.";
  $("ban-form").hidden = protectedAccount || !me.permissions.includes("ban");
  $("unban").hidden = protectedAccount || !user.ban || !me.permissions.includes("unban");
  $("kick").hidden = protectedAccount || !!user.ban || !me.permissions.includes("kick");
  $("permissions-form").hidden = !me.owner || protectedAccount;
  $("profile-link").href = "/users/" + user.playerId;
  $("profile-link").hidden = !!user.ban;
  $("account-history").hidden = !me.permissions.includes("history");
  $("ban-details").hidden = !user.ban;
  if (user.ban) {
    $("current-ban-reason").textContent = user.ban.reason;
    $("current-ban-note").textContent = user.ban.note || "No additional note.";
    $("current-ban-until").textContent = date(user.ban.expiresAt);
  }
  if (resetForms) {
    $("ban-form").reset();
    $("permissions-form").reset();
  }
  for (const input of $("permission-options").querySelectorAll("input")) input.checked = user.permissions.includes(input.value);
  preview();
}
async function findAccount(query) {
  if (busy) return;
  const revision = ++searchRevision;
  status("Finding account\u2026");
  target = null;
  $("account").hidden = true;
  $("account-empty").hidden = true;
  try {
    const data = await api("users?q=" + encodeURIComponent(query));
    if (revision !== searchRevision) return;
    show(data.user);
    status("");
  } catch (error) {
    if (revision === searchRevision) {
      $("account-empty").hidden = false;
      status(error.message, true);
    }
  }
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  $("refresh-dashboard").disabled = true;
  $("updated").textContent = "Refreshing\u2026";
  const tasks = [["Overview", summary, "metric-users"], ["Active bans", bans, "bans-message"], ["Administrators", staff, "staff-message"], ["History", history, "history-count"], ["Faces", faces, "faces-count"], ["Creations", creations, "creations-message"], ["Appeals", appeals, "appeals-message"], ["Player reports", reports, "reports-message"]];
  const results = await Promise.allSettled(tasks.map(async ([name, load]) => {
    await load();
    return name;
  }));
  const failures = [];
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      failures.push(tasks[i][0]);
      if (i) $(tasks[i][2]).textContent = result.reason.message;
    }
  });
  $("updated").textContent = (failures.length ? "Some panels could not refresh \xB7 " : "Updated ") + (/* @__PURE__ */ new Date()).toLocaleTimeString();
  refreshing = false;
  $("refresh-dashboard").disabled = busy;
  return failures;
}
async function action(kind, extra = {}) {
  if (busy || !target) return;
  const chosen = { playerId: target.playerId, username: target.username };
  const question = kind === "ban" ? "Ban " + chosen.username + " for " + $("duration").selectedOptions[0].textContent.toLowerCase() + "?\nReason: " + extra.reason : kind === "permissions" ? "Save administrator permissions for " + chosen.username + "?" : kind === "unban" ? "Remove the ban for " + chosen.username + "?" : "Remove " + chosen.username + " from their current game?";
  if (!confirm(question)) return;
  setBusy(true);
  ++searchRevision;
  status("Saving\u2026");
  try {
    await api("action", { action: kind, playerId: chosen.playerId, ...extra });
    const result = await Promise.allSettled([api("users?q=" + chosen.playerId), refresh()]);
    if (result[0].status === "fulfilled") show(result[0].value.user);
    else {
      $("account").hidden = true;
      target = null;
    }
    status(result[0].status === "rejected" ? "Action saved. Search for the account again to refresh its details." : "Saved changes for " + chosen.username + ".");
  } catch (error) {
    status(error.message, true);
  } finally {
    setBusy(false);
    $("refresh-dashboard").disabled = refreshing;
  }
}
function stopLive() {
  clearTimeout(retry);
  retry = null;
  source?.close();
  source = null;
}
function connectLive() {
  if (source || disposed || document.hidden) return;
  source = new EventSource("/api/games/live");
  const current = source;
  current.onmessage = (event) => {
    if (source !== current) return;
    try {
      const data = JSON.parse(event.data);
      if (!Array.isArray(data.games)) throw new Error();
      const counts = new Map(data.games.filter((game) => Object.hasOwn(GAMES, game.id) && Number.isSafeInteger(game.players) && game.players >= 0).map((game) => [game.id, game.players]));
      if (Object.keys(GAMES).some((id) => !counts.has(id))) throw new Error();
      $("metric-online").textContent = [...counts.values()].reduce((sum, n) => sum + n, 0).toLocaleString();
      $("live-state").textContent = "Live across all six games";
      $("live-badge").textContent = "Live";
      $("live-badge").className = "admin-badge badge-active";
      $("live-games").replaceChildren(...Object.entries(GAMES).map(([id, game]) => {
        const li = make("li"), link = make("a", "", game.name);
        link.href = "/games/" + id + "/";
        li.append(link, make("strong", "", String(counts.get(id))));
        return li;
      }));
    } catch {
      liveUnavailable();
    }
  };
  current.onerror = () => {
    if (source !== current) return;
    liveUnavailable();
    stopLive();
    if (!disposed && !document.hidden) retry = setTimeout(connectLive, 3e3);
  };
}
function liveUnavailable() {
  $("metric-online").textContent = "\u2014";
  $("live-state").textContent = "Live player counts unavailable";
  $("live-badge").textContent = "Reconnecting";
  $("live-badge").className = "admin-badge";
  $("live-games").replaceChildren(make("li", "", "Reconnecting to game activity\u2026"));
}
$("search").addEventListener("submit", (event) => {
  event.preventDefault();
  findAccount($("query").value.trim());
});
$("ban-form").addEventListener("submit", (event) => {
  event.preventDefault();
  action("ban", { reason: $("reason").value.trim(), note: $("note").value.trim(), duration: Number($("duration").value) });
});
$("permissions-form").addEventListener("submit", (event) => {
  event.preventDefault();
  action("permissions", { permissions: [...$("permission-options").querySelectorAll("input:checked")].map((input) => input.value) });
});
$("unban").onclick = () => action("unban");
$("kick").onclick = () => action("kick");
$("reason-preset").onchange = () => {
  if ($("reason-preset").value) $("reason").value = $("reason-preset").value;
  preview();
};
for (const id of ["reason", "note", "duration"]) $(id).addEventListener("input", preview);
for (const id of ["history-search", "history-action"]) $(id).addEventListener("input", renderHistory);
for (const id of ["creations-kind", "creations-state"]) $(id).addEventListener("change", () => creations().catch((error) => status(error.message, true)));
var creationsTimer;
$("creations-search").addEventListener("input", () => {
  clearTimeout(creationsTimer);
  creationsTimer = setTimeout(() => creations().catch((error) => status(error.message, true)), 300);
});
$("account-history").onclick = () => {
  $("history-search").value = target?.username || "";
  $("history-action").value = "";
  renderHistory();
  selectPanel("history-section");
  $("history-section").scrollIntoView({ behavior: "smooth" });
};
$("refresh-history").onclick = async () => {
  if (busy) return;
  $("refresh-history").disabled = true;
  try {
    await history();
  } catch (error) {
    status(error.message, true);
  } finally {
    $("refresh-history").disabled = busy;
  }
};
$("face-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  const file = $("face-file").files[0], name = $("face-name").value.trim();
  if (!file) return;
  setBusy(true);
  status("Uploading face\u2026");
  try {
    const bitmap = await createImageBitmap(file);
    const square = bitmap.width === bitmap.height;
    bitmap.close();
    if (!square) throw new Error("The image must be square, like 256 \xD7 256.");
    const response = await fetch("/api/admin/faces?name=" + encodeURIComponent(name), { method: "POST", headers: { "Content-Type": file.type }, body: file, cache: "no-store", signal: AbortSignal.timeout(15e3) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not add the face.");
    $("face-form").reset();
    await faces();
    status('Added the face "' + data.face.name + '".');
  } catch (error) {
    status(error.message, true);
  } finally {
    setBusy(false);
    $("refresh-dashboard").disabled = refreshing;
  }
});
$("refresh-dashboard").onclick = async () => {
  if (!busy) {
    const failures = await refresh();
    status(failures?.length ? "Could not refresh: " + failures.join(", ") : "Dashboard refreshed.", !!failures?.length);
  }
};
document.addEventListener("visibilitychange", () => document.hidden ? stopLive() : me && connectLive());
addEventListener("pagehide", () => {
  disposed = true;
  stopLive();
});
try {
  me = await api("me");
  reports = createReportQueue({ me, api, status, setBusy, isBusy: () => busy });
  appeals = createAppealQueue({ me, api, status, setBusy, isBusy: () => busy });
  $("identity").textContent = "Signed in as " + me.username + " \xB7 " + (me.coOwner ? "Co-owner" : me.owner ? "Owner" : "Moderator");
  $("role-label").textContent = me.coOwner ? "Co-owner access" : me.owner ? "Owner access" : "Moderator access";
  $("my-permissions").append(...tags(me.permissions));
  $("access-help").textContent = me.owner ? "You can manage administrators and their permissions." : "Your assigned permissions are shown above. Only an owner can change administrator access.";
  for (const [value, label] of Object.entries(labels)) {
    const input = make("input");
    input.type = "checkbox";
    input.value = value;
    const row = make("label"), text = make("span", "", label);
    text.append(make("small", "", descriptions[value]));
    row.append(input, text);
    $("permission-options").append(row);
  }
  for (const name of ["staff-section", "staff-link"]) $(name).hidden = !me.owner;
  for (const name of ["history-section", "history-link"]) $(name).hidden = !me.permissions.includes("history");
  for (const name of ["bans-section", "bans-link"]) $(name).hidden = !me.permissions.some((p) => ["ban", "unban", "history"].includes(p));
  for (const name of ["faces-section", "faces-link"]) $(name).hidden = !me.permissions.includes("faces");
  for (const name of ["creations-section", "creations-link"]) $(name).hidden = !me.permissions.includes("creations");
  setBusy(false);
  connectLive();
  const failures = await refresh();
  status(failures?.length ? "Some dashboard panels could not load. You can refresh to try again." : "", !!failures?.length);
} catch (error) {
  status(error.message, true);
  setBusy(true);
}
function selectPanel(id) {
  const link = [...document.querySelectorAll(".admin-nav a")].find((a) => a.hash === "#" + id && !a.hidden);
  if (!link) id = "accounts-section";
  $("admin-main").dataset.panel = id;
  for (const a of document.querySelectorAll(".admin-nav a")) {
    if (a.hash === "#" + id) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}
for (const a of document.querySelectorAll(".admin-nav a")) a.addEventListener("click", () => selectPanel(a.hash.slice(1)));
addEventListener("hashchange", () => selectPanel(location.hash.slice(1)));
selectPanel(location.hash.slice(1));
if (me?.owner) {
  $("cleanup-link").hidden = false;
  $("cleanup-section").hidden = false;
}
var cleanupCandidates = [];
$("scan-bots").onclick = async () => {
  if (busy) return;
  setBusy(true);
  $("cleanup-status").textContent = "Scanning\u2026";
  try {
    const data = await api("bot-cleanup");
    cleanupCandidates = data.users;
    $("cleanup-list").replaceChildren(...data.users.map((user) => make("li", "", user.username + " \xB7 #" + user.playerId)));
    $("cleanup-status").textContent = data.users.length + " bots found.";
    $("delete-bots").hidden = !data.users.length;
  } catch (error) {
    $("cleanup-status").textContent = error.message;
  } finally {
    setBusy(false);
  }
};
$("delete-bots").onclick = async () => {
  if (busy || !cleanupCandidates.length) return;
  if (!confirm("Delete the " + cleanupCandidates.length + " listed accounts? They will be signed out, their known IP addresses banned, and their accounts removed.")) return;
  setBusy(true);
  $("cleanup-status").textContent = "Deleting bots\u2026";
  try {
    const data = await api("bot-cleanup", { users: cleanupCandidates });
    $("cleanup-status").textContent = "Deleted " + data.deleted + " accounts.";
    $("cleanup-list").replaceChildren();
    $("delete-bots").hidden = true;
    cleanupCandidates = [];
    await refresh();
  } catch (error) {
    $("cleanup-status").textContent = error.message;
  } finally {
    setBusy(false);
  }
};
