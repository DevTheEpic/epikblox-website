// /profile-details.js
import { api } from "/new/client/pages/community.js";
import { renderEquippedItems } from "/equipped-items.js";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
function setupProfileDetails(player) {
  const profile = document.getElementById("profile");
  if (!profile) return;
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className || "";
    if (text !== void 0) node.textContent = text;
    return node;
  };
  let tabs = profile.querySelector("#horizontal-tabs"), about = profile.querySelector("#about");
  if (!about) {
    about = make("section", "tab-pane active");
    about.id = "about";
    while (profile.firstChild) about.append(profile.firstChild);
    profile.append(about);
    tabs = make("ul", "profile-tabs");
    tabs.id = "horizontal-tabs";
    const li2 = make("li", "active"), link2 = make("a", "", "About");
    link2.href = "#about";
    link2.id = "tab-about";
    li2.append(link2);
    tabs.append(li2);
    profile.prepend(tabs);
  }
  const bio = make("section", "section profile-bio");
  bio.append(make("h3", "", "About"), make("p", "profile-bio-text", player.bio || "This player has not written a bio yet."));
  about.prepend(bio);
  const wearing = profile.querySelector(".profile-avatar-right");
  if (wearing) {
    const list = make("ul", "account-equipped");
    wearing.replaceChildren(list);
    renderEquippedItems(list, player.equippedItems || [], player.face);
  }
  const creations = make("section", "tab-pane profile-creations");
  creations.id = "creations";
  creations.hidden = true;
  creations.append(make("h3", "", "Creations"));
  const status = make("p", "", "Choose Creations to see this player\u2019s games."), grid = make("div", "profile-games");
  status.setAttribute("role", "status");
  creations.append(status, grid);
  about.after(creations);
  const li = make("li", "rbx-tab"), link = make("a", "rbx-tab-heading");
  link.href = "#creations";
  link.id = "tab-creations";
  link.append(make("span", "text-lead", "Creations"));
  li.append(link);
  tabs.append(li);
  tabs.setAttribute("role", "tablist");
  let loaded = false, loading = false;
  async function loadGames() {
    if (loaded || loading) return;
    loading = true;
    status.textContent = "Loading games\u2026";
    try {
      const { games } = await api("/api/community-games?creator=" + player.playerId);
      grid.replaceChildren(...games.map((game) => {
        const card = make("a", "profile-game");
        card.href = game.url;
        const image = make("img");
        image.src = game.thumbnail;
        image.alt = game.name + " map";
        image.loading = "lazy";
        image.width = 240;
        image.height = 150;
        image.onerror = () => {
          image.onerror = null;
          image.src = "/assets/game-thumbnail-fallback.svg";
        };
        card.append(image, make("strong", "", game.name));
        return card;
      }));
      status.textContent = games.length ? "" : player.username + " has no published games yet.";
      loaded = true;
    } catch (error) {
      status.textContent = error.message + " ";
      const retry = make("button", "", "Retry");
      retry.type = "button";
      retry.onclick = loadGames;
      status.append(retry);
    } finally {
      loading = false;
    }
  }
  const links = [...tabs.querySelectorAll("a")];
  function select(id, focus = false) {
    for (const a of links) {
      const active = a.hash === "#" + id;
      a.setAttribute("aria-selected", String(active));
      a.tabIndex = active ? 0 : -1;
      a.parentElement.classList.toggle("active", active);
      if (active && focus) a.focus();
    }
    for (const panel of [about, creations]) {
      panel.hidden = panel.id !== id;
      panel.classList.toggle("active", panel.id === id);
    }
    if (id === "creations") loadGames();
  }
  for (const a of links) {
    a.setAttribute("role", "tab");
    a.setAttribute("aria-controls", a.hash.slice(1));
    a.onclick = (event) => {
      event.preventDefault();
      history.replaceState(null, "", a.hash);
      select(a.hash.slice(1));
    };
    a.onkeydown = (event) => {
      if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const target = event.key === "Home" ? links[0] : event.key === "End" ? links.at(-1) : links[(links.indexOf(a) + 1) % links.length];
        select(target.hash.slice(1), true);
      }
    };
  }
  for (const panel of [about, creations]) {
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", "tab-" + panel.id);
  }
  select(location.hash === "#creations" ? "creations" : "about");
}
export {
  setupProfileDetails
};
