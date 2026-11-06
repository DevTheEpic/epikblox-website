// /new/shared-header.js
(async () => {
  const placeholder = document.getElementById("shared-header");
  let header = document.getElementById("site-header");
  if (!placeholder && !header) return;
  try {
    let addAuthorizedLink2 = function(href, label, iconName, current) {
      const link = document.createElement("a");
      link.href = href;
      const icon = document.createElement("span");
      icon.className = iconName;
      icon.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.textContent = label;
      link.append(icon, text);
      if (current) link.setAttribute("aria-current", "page");
      header.querySelector(".site-extra-links")?.append(link);
    };
    var addAuthorizedLink = addAuthorizedLink2;
    const session = import("/new/client/site.js?v=build-59").then(({ getSession }) => getSession());
    session.catch(() => {
    });
    if (!header) {
      const response = await fetch("/new/navbar.html", {
        signal: AbortSignal.timeout(8e3)
      });
      if (!response.ok) throw new Error("Navigation unavailable.");
      const page = new DOMParser().parseFromString(
        await response.text(),
        "text/html"
      );
      header = page.getElementById("site-header");
      if (!header) throw new Error("Navigation unavailable.");
      placeholder.replaceWith(header);
    }
    document.dispatchEvent(new Event("epik:navigation-ready"));
    const { installNavigation } = await import("/new/site-navigation.js?v=2016-1");
    installNavigation(header);
    const normalizePath = (value) => value.replace(/^\/new(?=\/|$)/, "").replace(/\/+$/, "") || "/home";
    const path = normalizePath(location.pathname);
    header.querySelectorAll(".site-nav a,.site-primary-links a").forEach((link) => {
      if (normalizePath(link.getAttribute("href")) === path) {
        link.setAttribute("aria-current", "page");
      }
    });
    const { setNames } = await import("/new/client/site.js?v=build-59");
    const user = await session;
    header.querySelector("[data-guest]").hidden = Boolean(user.loggedIn);
    header.querySelector("[data-member]").hidden = !user.loggedIn;
    if (user.loggedIn) setNames(user);
    const profile = header.querySelector("[data-personal-profile]");
    if (profile) {
      profile.hidden = !user.loggedIn;
      const id = Number(user.playerId);
      profile.querySelector("a").href = Number.isSafeInteger(id) && id > 0 ? "/users/" + id : "/account";
      if (path === "/users/" + id) profile.querySelector("a").setAttribute("aria-current", "page");
    }
    if (user.loggedIn) addAuthorizedLink2("/build", "Build", "icon-nav-inventory", path === "/build");
    if (user.canCreate) addAuthorizedLink2("/create", "Create", "icon-nav-charactercustomizer", path.startsWith("/create"));
    if (user.admin) addAuthorizedLink2("/admin", "Admin", "icon-nav-settings", path === "/admin");
  } catch {
    if (placeholder?.isConnected) {
      const link = document.createElement("a");
      link.href = "/home";
      link.textContent = "EpikBlox Home";
      placeholder.replaceChildren(link);
    }
  }
})();
