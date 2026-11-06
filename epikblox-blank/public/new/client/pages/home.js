// /pages/home.js
import { getSession, setNames } from "/new/client/site.js?v=build-59";
import { paintAvatar } from "/avatars.js?v=build-59";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var links = document.getElementById("home-links");
var memberLinks = links.innerHTML;
links.innerHTML = '<form class="auth-form" action="/new/login" method="post"><label for="home-identifier">Character name or Email</label><input id="home-identifier" name="identifier" autocomplete="username" required maxlength="254"><label for="home-password">Password</label><input id="home-password" name="password" type="password" autocomplete="current-password" required maxlength="128"><button type="submit">Sign In</button></form><a href="/new/forgot">Forgot your password?</a><a class="button yellow" href="/new/signup">Sign Up</a>';
try {
  const user = await getSession();
  if (user.loggedIn) {
    links.innerHTML = memberLinks;
    const name = document.createElement("span");
    name.dataset.username = "";
    document.querySelector(".welcome").replaceChildren("Hello, ", name, "!");
    setNames(user);
    document.getElementById("home-avatar").hidden = false;
    paintAvatar(document.getElementById("avatar"), user.data?.bodyColors, user.username, user.data?.avatarMaterial, user.data?.equippedItems, user.data?.face);
  }
} catch (error) {
  const status = document.getElementById("status");
  status.hidden = false;
  status.textContent = error.message;
}
