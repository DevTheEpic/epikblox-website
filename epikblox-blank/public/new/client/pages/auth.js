// /pages/auth.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var messages = {
  invalid_login: "The character name, verified email, or password is incorrect.",
  invalid_factor: "Enter a fresh 6-digit authenticator code or an unused recovery code with your password.",
  wrong_key: "That alpha key is incorrect.",
  invalid_name: "Use 3\u201320 letters, numbers, or underscores. Bot names are not allowed.",
  invalid_password: "Use a password between 8 and 128 characters.",
  name_taken: "That character name is already taken.",
  server_error: "The server had a problem. Please try again."
};
var error = new URLSearchParams(location.search).get("error");
document.getElementById("message").textContent = messages[error] || "";
var factor = document.getElementById("login-factor");
if (factor && error === "invalid_factor") {
  factor.hidden = false;
  document.getElementById("twoFactorCode").required = true;
  document.getElementById("twoFactorCode").focus();
}
