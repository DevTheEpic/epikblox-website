(() => {
  // /app-context.js
  var __epikCopyLocation = globalThis.location;
  var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
  (() => {
    const root = document.documentElement;
    if (!root.dataset.epikApp && /EpikbloxApp\/Android\//.test(navigator.userAgent)) root.dataset.epikApp = "android";
    if (!root.dataset.epikApp && /EpikbloxApp\/Desktop\//.test(navigator.userAgent)) root.dataset.epikApp = "desktop";
    if (root.dataset.epikApp) document.addEventListener("contextmenu", (event) => event.preventDefault(), { capture: true });
    if (root.dataset.epikApp && /^\/download(?:\/(?:index\.html)?)?$/.test(__epikCopyPathname)) location.replace("/home");
  })();
})();
