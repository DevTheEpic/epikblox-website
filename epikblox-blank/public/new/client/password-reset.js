// /password-reset.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
const el=id=>document.getElementById(id);let token=null,busy=false;
function showResetRoute109(){
 token=new URLSearchParams(location.hash.slice(1)).get('token');
 el('reset-request').hidden=!!token;el('reset-complete').hidden=!token;
 el('new-password').value='';el('confirm-password').value='';el('reset-status').textContent='';
}
addEventListener('hashchange',showResetRoute109);showResetRoute109();
for (const id of ["reset-request", "reset-complete"]) el(id).addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  if (id === "reset-complete" && el("new-password").value !== el("confirm-password").value) {
    el("reset-status").textContent = "The passwords do not match.";
    return;
  }
  busy = true;
  document.querySelectorAll("#reset-request button,#reset-complete button").forEach((button) => button.disabled = true);
  el("reset-status").textContent = "Working...";
  try {
    const response = await fetch("/api/password-reset/" + (id === "reset-request" ? "request" : "complete"), { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15e3), body: JSON.stringify(id === "reset-request" ? { email: el("reset-email").value } : { token, password: el("new-password").value }) });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Password reset failed. Please try again.");
    el("reset-status").textContent = data.reset ? "Password reset. Log in with your new password and authenticator if enabled." : data.message;
    if (data.reset) {
      el("new-password").value = "";
      el("confirm-password").value = "";
      el("reset-complete").hidden = true;
      history.replaceState(null, "", "/forgot");
    }
  } catch (error) {
    el("reset-status").textContent = error.message;
  } finally {
    busy = false;
    document.querySelectorAll("#reset-request button,#reset-complete button").forEach((button) => button.disabled = false);
  }
});
