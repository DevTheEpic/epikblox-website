(() => {
  // /app-updates.js
  var __epikCopyLocation = globalThis.location;
  var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
  (() => {
    const api = window.epikAppUpdates;
    if (!api || document.documentElement.dataset.epikApp !== "desktop") return;
    const start = () => {
      if (/^\/(play|build)(\/|$)/.test(__epikCopyPathname)) return;
      const box = document.createElement("aside");
      box.className = "app-update-status";
      box.setAttribute("aria-label", "App updates");
      const label = document.createElement("span");
      label.setAttribute("role", "status");
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Check for updates";
      retry.dataset.icon = "refresh";
      box.append(label, retry);
      document.body.append(box);
      let phase = "idle";
      const render = (state) => {
        phase = state.phase;
        label.textContent = "Epikblox " + state.version + " \xB7 " + state.message;
        retry.disabled = ["checking", "downloading", "installing"].includes(phase);
        retry.textContent = phase === "error" ? "Retry update" : phase === "ready" ? "Install update" : "Check for updates";
      };
      retry.onclick = () => {
        retry.disabled = true;
        (phase === "ready" ? api.install() : api.check()).then(() => api.state()).then(render).catch(() => {
          retry.disabled = false;
          label.textContent = "Could not check for updates. Reopen Epikblox and try again.";
        });
      };
      api.subscribe(render);
      api.state().then(render).catch(() => {
      });
      window.addEventListener("online", () => api.check().catch(() => {
      }));
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  })();
})();
