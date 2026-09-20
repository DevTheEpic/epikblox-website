import {requireUser,setNames} from '/site.js';
import {paintAvatar} from '/avatars.js';

try {
  const user = await requireUser();

  if (user) {
    setNames(user);
    document.getElementById('status').hidden = true;
    document.getElementById('home-content').hidden = false;
    paintAvatar(document.getElementById('avatar'),user.data?.bodyColors,user.username,user.data?.avatarMaterial);
  }
} catch (error) {
  document.getElementById('status').textContent = error.message;
}

