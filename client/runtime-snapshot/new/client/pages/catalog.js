// /pages/catalog.js
import { cardWindow, debounce } from "/card-window.js";
import { queueCatalogPreview } from "/avatars.js?v=build-59";
import { catalogItem } from "/catalog-items.js";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var $ = (id) => document.getElementById(id);
var categories = { all: ["All items", null], "8": ["Accessories", "accessory"], "2": ["T-Shirts", "tshirt"], "11": ["Shirts", "shirt"], "12": ["Pants", "pants"], "17": ["Character Packages", "package"] };
var params = new URLSearchParams(location.search);
var category = Object.hasOwn(categories, params.get("c")) ? params.get("c") : "8";
var catalog = { items: [], owned: [], loggedIn: false };
var creations = [];
$("query").value = params.get("q") || "";
if (["newest", "oldest", "name"].includes(params.get("sort"))) $("catalog-sort").value = params.get("sort");
try {
  const responses = await Promise.all([fetch("/api/catalog"), fetch("/api/catalog/creations")]);
  if (!responses.every((r) => r.ok)) throw Error("The catalog could not load. Reload to try again.");
  catalog = await responses[0].json();
  creations = (await responses[1].json()).items || [];
} catch (error) {
  $("catalog-status").textContent = error.message;
}
var owned = new Set(catalog.owned || []);
var items = [...(catalog.items || []).map((item) => ({ ...item, kind: "accessory", creator: catalogItem(item.id)?.creator })), ...creations];
function card(item) {
  const article = document.createElement("article");
  article.className = "accessory-card";
  const image = new Image(240, 240);
  image.alt = item.name + " on a gray avatar";
  const title = document.createElement("h3");
  title.textContent = item.name;
  const byline = document.createElement("p");
  if (item.creator?.name) {
    if (item.creator.id) {
      const link = document.createElement("a");
      link.href = "/users/" + item.creator.id;
      link.textContent = item.creator.name;
      byline.append("By ", link);
    } else byline.textContent = "By " + item.creator.name;
  }
  const price = document.createElement("p");
  price.textContent = (item.price || 0) === 0 ? "Free" : "Price: " + item.price;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = owned.has(item.id) ? "Owned" : "Buy";
  button.disabled = owned.has(item.id);
  button.setAttribute("aria-label", button.textContent + " " + item.name);
  button.onclick = async () => {
    if (!catalog.loggedIn) {
      location.href = "/login";
      return;
    }
    button.disabled = true;
    $("catalog-status").textContent = "Buying " + item.name + "\u2026";
    try {
      const response = await fetch("/api/catalog/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: item.id }) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not buy this item.");
      owned.add(item.id);
      const tab = { accessory: "accessories", shirt: "shirts", tshirt: "tshirts", pants: "pants", package: "packages" }[item.kind], link = document.createElement("a");
      link.href = "/character#" + tab;
      link.textContent = "Equip it";
      $("catalog-status").replaceChildren(item.name + " added to your wardrobe. ", link);
      render();
    } catch (error) {
      button.disabled = false;
      $("catalog-status").textContent = error.message;
    }
  };
  article.append(image, title, byline, price, button);
  queueCatalogPreview(image, item);
  return article;
}
var windowed = cardWindow($("catalog"), card, { update: (article, item) => {
  const button = article.querySelector("button");
  button.textContent = owned.has(item.id) ? "Owned" : "Buy";
  button.disabled = owned.has(item.id);
} });
var filterKey = "";
function render() {
  const query = $("query").value.trim().toLowerCase(), sort = $("catalog-sort").value, show = $("catalog-owned").value, kind = categories[category][1];
  const found = items.filter((item) => (!kind || item.kind === kind) && (item.name + " " + (item.creator?.name || "")).toLowerCase().includes(query) && (show === "all" || owned.has(item.id) === (show === "owned")));
  const time = (item) => Date.parse(item.createdAt || "") || 0;
  found.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : (sort === "newest" ? -1 : 1) * (time(a) - time(b)) || a.name.localeCompare(b.name));
  const key = JSON.stringify([query, sort, show, kind]);
  windowed.set(found, key !== filterKey);
  filterKey = key;
  $("catalog-heading").textContent = categories[category][0];
  $("catalog-count").textContent = found.length + " " + (found.length === 1 ? "item" : "items");
  $("empty").hidden = found.length > 0;
  $("empty").textContent = "No items match these filters.";
  for (const link of document.querySelectorAll("[data-category]")) {
    if (link.dataset.category === category) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const url = new URL(location.href);
  url.search = new URLSearchParams({ c: category, sort, ...query ? { q: $("query").value } : {} });
  history.replaceState(null, "", url);
}
for (const link of document.querySelectorAll("[data-category]")) link.onclick = (event) => {
  event.preventDefault();
  category = link.dataset.category;
  render();
};
$("search").onsubmit = (event) => {
  event.preventDefault();
  render();
};
var search = debounce(render);
$("query").oninput = search;
$("catalog-sort").onchange = render;
$("catalog-owned").onchange = render;
render();
addEventListener("pagehide", () => {
  search.cancel();
  windowed.dispose();
}, { once: true });
