// /pages/account.js
import { setupBioSettings } from "/new/client/account-bio.js";
import { setupAccountSections } from "/new/client/account-sections.js";
import { requireUser, setNames, dateText } from "/new/client/site.js?v=build-59";
import { renderEquippedItems } from "/equipped-items.js";
import { paintAvatar } from "/avatars.js?v=build-59";
import { setupEmailSettings } from "/account-email.js?v=1";
import { setupAccountSecurity } from "/account-security.js?v=2";
import { renderProfileStats } from "/profile-stats.js?v=1";
import { setupDiscordSettings } from "/account-discord.js?v=1";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
try {
  const user = await requireUser();
  if (user) {
    setNames(user);
    setupBioSettings(user);
    document.getElementById("joined").textContent = dateText(user.data?.joinedAt);
    document.getElementById("membership").textContent = user.data?.isAlphaUser ? "Alpha member" : "Member";
    document.getElementById("account").hidden = false;
    document.getElementById("status").hidden = true;
    paintAvatar(document.getElementById("avatar"), user.data?.bodyColors, user.username, user.data?.avatarMaterial, user.data?.equippedItems, user.data?.face);
    renderEquippedItems(document.getElementById("account-equipped"), user.data?.equippedItems || [], user.data?.face);
    const emailPanel = document.getElementById("email-settings");
    let emailStarted = false;
    emailPanel.addEventListener("toggle", () => {
      if (emailPanel.open && !emailStarted) {
        emailStarted = true;
        setupEmailSettings();
      }
    });
    if (emailPanel.open && !emailStarted) {
      emailStarted = true;
      setupEmailSettings();
    }
    setupAccountSections(user);
    setupAccountSecurity();
    setupDiscordSettings();
    fetch("/api/account/stats", { cache: "no-store", signal: AbortSignal.timeout(15e3) }).then(async (response) => {
      if (!response.ok) throw Error();
      return response.json();
    }).then(({ stats }) => renderProfileStats(document, stats)).catch(() => renderProfileStats(document, null));
  }
} catch (error) {
  document.getElementById("status").textContent = error.message;
}
addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
