// /account-bio.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
function setupBioSettings(user) {
  const host = document.getElementById("account-bio-slot") || document.getElementById("account");
  if (!host) return;
  const section = document.createElement("section");
  section.className = "panel account-bio";
  section.innerHTML = '<h2 class="panel-title">About Me</h2><form class="panel-body"><label for="account-bio">Your public bio</label><textarea id="account-bio" maxlength="500" rows="5" placeholder="Tell other players about yourself."></textarea><p class="muted">Up to 500 characters. The chat filter applies.</p><button class="button" type="submit">Save bio</button><p role="status"></p></form>';
  const input = section.querySelector("textarea"), form = section.querySelector("form"), status = section.querySelector("[role=status]"), button = section.querySelector("button");
  input.value = user.data?.bio || "";
  form.onsubmit = async (event) => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = "Saving\u2026";
    try {
      const response = await fetch("/api/account/bio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bio: input.value }), signal: AbortSignal.timeout(15e3) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not save your bio.");
      input.value = result.bio;
      status.textContent = "Bio saved.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  host.append(section);
}
export {
  setupBioSettings
};
