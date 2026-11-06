// /pages/classic-browse.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
function browse(config, render, defaults = {}, { pagination = false } = {}) {
  const query = document.getElementById("query");
  function read() {
    const params = new URLSearchParams(location.search), state2 = { q: (params.get("q") || "").slice(0, 100) };
    for (const [key, values] of Object.entries(config)) state2[key] = Object.hasOwn(values, params.get(key)) ? params.get(key) : defaults[key] || Object.keys(values)[0];
    if (pagination) state2.page = String(Math.max(1, Math.floor(Number(params.get("page"))) || 1));
    return state2;
  }
  let state = read();
  function update(push = false) {
    render(state);
    query.value = state.q;
    const params = new URLSearchParams(state);
    if (!state.q) params.delete("q");
    if (push) history.pushState(null, "", "/new" + __epikCopyPathname + "?" + params);
    document.querySelectorAll("[data-filter]").forEach((link) => {
      const key = link.dataset.filter, value = link.dataset.value;
      link.setAttribute("aria-current", String(state[key] === value));
      const target = new URLSearchParams(params);
      target.set(key, value);
      if (pagination) target.set("page", "1");
      link.href = "/new" + __epikCopyPathname + "?" + target;
    });
  }
  document.querySelectorAll("[data-filter]").forEach((link) => link.addEventListener("click", (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state[link.dataset.filter] = link.dataset.value;
    if (pagination) state.page = "1";
    update(true);
  }));
  document.getElementById("search").addEventListener("submit", (event) => {
    event.preventDefault();
    state.q = query.value.trim().slice(0, 100);
    if (pagination) state.page = "1";
    update(true);
  });
  query.addEventListener("input", () => {
    state.q = query.value.slice(0, 100);
    if (pagination) state.page = "1";
    render(state);
  });
  addEventListener("popstate", () => {
    state = read();
    update();
  });
  update();
  return { setPage(page) {
    if (!pagination) return;
    state.page = String(page);
    update(true);
  } };
}
export {
  browse
};
