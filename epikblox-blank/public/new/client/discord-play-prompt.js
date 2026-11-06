// /discord-play-prompt.js
import { getSession } from "/new/client/site.js?v=build-59";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var opening = false;
async function promptDiscordBeforePlay(destination) {
  if (opening) return;
  opening = true;
  try {
    const user = await getSession();
    if (!user.loggedIn) {
      location.assign("/login");
      return;
    }
    const response = await fetch("/api/policy", { cache: "no-store", signal: AbortSignal.timeout(15e3) });
    if (!response.ok) throw Error("Could not check your Discord connection. Please try again.");
    const policy = await response.json();
    if (policy.discordLinked) {
      location.assign(destination);
      return;
    }
    const dialog = document.createElement("dialog");
    dialog.className = "policy-notice discord-play-prompt";
    dialog.setAttribute("aria-labelledby", "discord-play-heading");
    dialog.innerHTML = '<h2 id="discord-play-heading">Link your Discord account</h2><p>Connect Discord in Settings before playing EpikBlox games.</p><p class="discord-play-availability"></p><div class="policy-actions"><a class="button" href="/new/account#discord-settings">Link Discord</a><button type="button">Cancel</button></div>';
    dialog.querySelector(".discord-play-availability").textContent = policy.discordAvailable ? "Your game account and Discord account will be connected." : "Discord linking is temporarily unavailable. You can still open your account settings.";
    const close = () => {
      dialog.close();
      dialog.remove();
    };
    dialog.querySelector("button").onclick = close;
    dialog.addEventListener("cancel", () => dialog.remove(), { once: true });
    if (!policy.discordRequired) {
      const later = document.createElement("button");
      later.type = "button";
      later.textContent = "Not now";
      later.onclick = () => {
        close();
        location.assign(destination);
      };
      dialog.querySelector(".policy-actions").append(later);
    }
    document.body.append(dialog);
    dialog.showModal();
  } catch (error) {
    const dialog = document.createElement("dialog");
    dialog.className = "policy-notice";
    const message = document.createElement("p"), button = document.createElement("button");
    message.textContent = error.message;
    button.textContent = "Close";
    button.onclick = () => {
      dialog.close();
      dialog.remove();
    };
    dialog.append(message, button);
    document.body.append(dialog);
    dialog.showModal();
  } finally {
    opening = false;
  }
}
document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a[href]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || !/^\/(?:new\/)?play(?:\/|$)/.test(url.pathname)) return;
  event.preventDefault();
  void promptDiscordBeforePlay(url.pathname + url.search + url.hash);
});
export {
  promptDiscordBeforePlay
};
