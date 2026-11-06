// /site.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var sessionTask;
function getSession() {
  sessionTask ||= fetch("/api/me", {
    cache: "no-store",
    signal: AbortSignal.timeout(15e3)
  }).then(async (response) => {
    if (response.status === 403) {
      const data = await response.json();
      if (data.banned) {
        location.replace("/banned");
        throw new Error("Account banned.");
      }
    }
    if (response.status === 401) return { loggedIn: false };
    if (!response.ok) throw new Error("Your account could not load. Please refresh.");
    return response.json();
  }).catch((error) => {
    sessionTask = null;
    throw error;
  });
  return sessionTask;
}
async function requireUser() {
  const user = await getSession();
  if (!user.loggedIn) {
    const status = document.getElementById("status") || document.querySelector("main");
    if (status) {
      status.hidden = false;
      const login = document.createElement("a");
      login.href = "/login";
      login.textContent = "Log in";
      const signup = document.createElement("a");
      signup.href = "/signup";
      signup.textContent = "create an account";
      status.replaceChildren("Welcome to EpikBlox! ", login, " or ", signup, " to use your account. You can browse Games and Catalog without signing in.");
    }
    return null;
  }
  return user;
}
function dateText(value) {
  if (!value) return "Unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  }).format(date);
}
function setNames(user) {
  document.querySelectorAll("[data-username]").forEach((element) => {
    element.textContent = user.username;
    if (element.tagName === "A" && user.playerId) element.href = "/users/" + user.playerId;
  });
}
document.querySelectorAll("[data-year]").forEach((element) => {
  element.textContent = (/* @__PURE__ */ new Date()).getFullYear();
});
export {
  dateText,
  getSession,
  requireUser,
  setNames
};
