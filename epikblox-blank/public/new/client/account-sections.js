// /account-sections.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
function setupAccountSections(user, { document: doc = document, window: win = window } = {}) {
  const tabs = [...doc.querySelectorAll("[data-settings-tab]")];
  if (!tabs.length) return;
  const panels = [...doc.querySelectorAll("[data-settings-panel]")];
  const aliases = { "discord-settings": "connections", discord: "connections", "security-settings": "security", "email-settings": "account", "account-bio": "account", "ui-preference": "appearance" };
  const known = new Set(tabs.map((tab) => tab.dataset.settingsTab));
  function currentSection() {
    const hash = win.location.hash.slice(1).replace(/^!\//, "");
    if (known.has(hash) || aliases[hash]) return aliases[hash] || hash;
    if (new URLSearchParams(win.location.search).has("discord") || new URLSearchParams(win.location.search).get("restricted") === "DISCORD_REQUIRED") return "connections";
    return aliases[hash] || hash || "account";
  }
  function select(name, { focus = false, history = false } = {}) {
    if (!known.has(name)) name = "account";
    for (const tab of tabs) {
      const active = tab.dataset.settingsTab === name;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    }
    for (const panel of panels) panel.hidden = panel.dataset.settingsPanel !== name;
    if (history) win.history.replaceState(null, "", "#" + name);
    doc.dispatchEvent(new win.CustomEvent("epik:settings-section", { detail: { section: name } }));
  }
  for (const tab of tabs) {
    tab.addEventListener("click", () => select(tab.dataset.settingsTab, { history: true }));
    tab.addEventListener("keydown", (event) => {
      const index = tabs.indexOf(tab);
      let next;
      if (["ArrowDown", "ArrowRight"].includes(event.key)) next = (index + 1) % tabs.length;
      if (["ArrowUp", "ArrowLeft"].includes(event.key)) next = (index + tabs.length - 1) % tabs.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = tabs.length - 1;
      if (next !== void 0) {
        event.preventDefault();
        select(tabs[next].dataset.settingsTab, { focus: true, history: true });
      }
    });
  }
  const narrow = win.matchMedia?.("(max-width:760px)"), tablist = doc.querySelector(".settings-tabs");
  const setOrientation = () => tablist?.setAttribute("aria-orientation", narrow?.matches ? "horizontal" : "vertical");
  narrow?.addEventListener("change", setOrientation);
  setOrientation();
  win.addEventListener("pagehide", () => narrow?.removeEventListener("change", setOrientation), { once: true });
  const profile = doc.getElementById("settings-profile-link");
  if (profile && Number.isSafeInteger(user?.playerId)) profile.href = (win.location.pathname.startsWith("/new/") ? "/users/" : "/users/") + user.playerId;
  const theme = doc.getElementById("settings-theme");
  const syncTheme = () => {
    if (theme) {
      theme.value = doc.documentElement.dataset.epikTheme === "black" ? "black" : "white";
      theme.disabled = !doc.getElementById("site-theme-toggle");
    }
  };
  if (theme) {
    theme.addEventListener("change", () => {
      const toggle = doc.getElementById("site-theme-toggle"), chosen = theme.value, current = doc.documentElement.dataset.epikTheme === "black" ? "black" : "white";
      if (toggle && chosen !== current) toggle.click();
      syncTheme();
    });
    const observer = new win.MutationObserver(syncTheme);
    observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-epik-theme"] });
    win.addEventListener("pagehide", () => observer.disconnect(), { once: true });
    doc.addEventListener("epik:navigation-ready", syncTheme);
    syncTheme();
  }
  win.addEventListener("hashchange", () => select(currentSection()));
  select(currentSection());
  if (["email-settings", "security-settings", "discord-settings"].includes(win.location.hash.slice(1))) {
    const target = doc.getElementById(win.location.hash.slice(1));
    if (target) target.open = true;
  }
}
export {
  setupAccountSections
};
