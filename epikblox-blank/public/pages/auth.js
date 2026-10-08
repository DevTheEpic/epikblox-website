const messages = {
  invalid_login:'The character name, verified email, or password is incorrect.',
  invalid_factor:'Enter a fresh 6-digit authenticator code or an unused recovery code with your password.',
  wrong_key:'That alpha key is incorrect.',
  invalid_name:'Use 3–20 letters, numbers, or underscores. Bot names are not allowed.',
  invalid_password:'Use a password between 8 and 128 characters.',
  name_taken:'That character name is already taken.',
  server_error:'The server had a problem. Please try again.'
};

const error = new URLSearchParams(location.search).get('error');
document.getElementById('message').textContent = messages[error] || '';

const factor=document.getElementById("login-factor");
if(factor&&error==="invalid_factor"){factor.hidden=false;document.getElementById("twoFactorCode").required=true;document.getElementById("twoFactorCode").focus();}
