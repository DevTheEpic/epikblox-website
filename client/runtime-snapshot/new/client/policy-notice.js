// /policy-notice.js
import { getSession } from "/new/client/site.js?v=build-59";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var exempt = /^\/(?:terms|privacy|appeals|banned)(?:\/|$)/.test(__epikCopyPathname);
async function showPolicyNotice() {
  if (exempt) return;
  const user = await getSession();
  if (!user.loggedIn) return;
  const policy = user.community || await fetch("/api/policy", { cache: "no-store", signal: AbortSignal.timeout(15e3) }).then((r) => {
    if (!r.ok) throw Error();
    return r.json();
  });
  if (policy.accepted) return;
  const dialog = document.createElement("dialog");
  dialog.className = "policy-notice";
  dialog.setAttribute("aria-labelledby", "policy-heading");
  dialog.innerHTML = '<h2 id="policy-heading" tabindex="-1">Our Terms of Service have updated</h2><p>Please read our updated <a href="/new/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="/new/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p><p>Discord connection is becoming a requirement for games. This helps us enforce bans and keep EpikBlox a safe community. Once enabled, accounts without Discord are suspended from those features until connected. You can still log in, manage your account, and appeal.</p><p id="policy-rollout"></p><p>You can disconnect or change Discord in My Account. Disconnecting does not remove bans or the identity association kept for ban enforcement.</p><label class="policy-eligibility"><input id="policy-eligible" type="checkbox"> I am at least 13, meet Discord\u2019s minimum age in my country, and have parent or guardian permission where required.</label><p>By choosing Agree, you accept the Terms and acknowledge the Privacy Policy. Reject logs you out. We will ask again when you next log in.</p><p class="policy-error" role="alert"></p><div class="policy-actions"><button type="button" id="policy-agree">Agree</button><button type="button" id="policy-reject">Reject</button></div>';
  dialog.querySelector("#policy-rollout").textContent = policy.discordRequired ? "Discord connection is required now." : "Discord enforcement is pending setup. You can currently play and post after agreeing.";
  document.body.append(dialog);
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.showModal();
  dialog.querySelector("h2").focus();
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const controls = [...dialog.querySelectorAll("a[href],button:not(:disabled),input:not(:disabled)")], first = controls[0], last = controls.at(-1);
    if (event.shiftKey && (!controls.includes(document.activeElement) || document.activeElement === first)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });
  const agree = dialog.querySelector("#policy-agree"), reject = dialog.querySelector("#policy-reject"), error = dialog.querySelector('[role="alert"]');
  async function submit(accept) {
    if (accept && !dialog.querySelector("#policy-eligible").checked) {
      error.textContent = "Please confirm that you meet the age requirements before agreeing. Otherwise, choose Reject.";
      return;
    }
    agree.disabled = reject.disabled = true;
    error.textContent = "";
    try {
      const response = await fetch(accept ? "/api/policy" : "/api/policy/reject", { method: "POST", credentials: "same-origin", redirect: "manual", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: policy.version, agree: true, eligible: true }), signal: AbortSignal.timeout(15e3) });
      if (!accept && (response.ok || response.status === 303 || response.type === "opaqueredirect")) {
        location.replace("/login");
        return;
      }
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Please try again.");
      if (user.community) user.community.accepted = true;
      dialog.close();
      dialog.remove();
      window.dispatchEvent(new Event("epik:policy-accepted"));
      if (policy.discordRequired && !policy.discordLinked) location.assign("/account#discord-settings");
    } catch (failure) {
      error.textContent = failure.message || "Could not save your choice. Please try again.";
      agree.disabled = reject.disabled = false;
    }
  }
  agree.addEventListener("click", () => submit(true));
  reject.addEventListener("click", () => submit(false));
}
showPolicyNotice().catch(() => {
});
