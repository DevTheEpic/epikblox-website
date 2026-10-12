import {requireUser,setNames,dateText} from '/site.js';
import {paintAvatar} from '/avatars.js';
import {setupEmailSettings} from '/account-email.js?v=1';
import {setupAccountSecurity} from '/account-security.js?v=2';
import {renderProfileStats} from '/profile-stats.js?v=1';
import {setupDiscordSettings} from '/account-discord.js?v=1';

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
    const emailPanel=document.getElementById("email-settings");
    let emailStarted=false;
    emailPanel.addEventListener("toggle",()=>{if(emailPanel.open&&!emailStarted){emailStarted=true;setupEmailSettings();}});
    setupAccountSecurity();
    setupDiscordSettings();
    fetch('/api/account/stats',{cache:'no-store',signal:AbortSignal.timeout(15000)})
      .then(async response=>{if(!response.ok)throw Error();return response.json();})
      .then(({stats})=>renderProfileStats(document,stats))
      .catch(()=>renderProfileStats(document,null));
  }
} catch (error) {
  document.getElementById('status').textContent = error.message;
}

