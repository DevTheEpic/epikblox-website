import {requireUser,setNames,dateText} from '/site.js';
import {paintAvatar} from '/avatars.js';
import {setupEmailSettings} from '/account-email.js?v=1';
import {setupAccountSecurity} from '/account-security.js?v=1';

try {
  const user = await requireUser();

  if (user) {
    setNames(user);
    document.getElementById('joined').textContent = dateText(user.data?.joinedAt);
    document.getElementById('membership').textContent =
      user.data?.isAlphaUser ? 'Alpha member' : 'Member';
    document.getElementById('account').hidden = false;
    document.getElementById('status').hidden = true;
    paintAvatar(document.getElementById('avatar'),user.data?.bodyColors,user.username,user.data?.avatarMaterial,user.data?.equippedItems,user.data?.face);
    setupEmailSettings();
    setupAccountSecurity();
  }
} catch (error) {
  document.getElementById('status').textContent = error.message;
}

