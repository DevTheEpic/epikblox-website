import {dateText} from '/site.js';
import {paintAvatar} from '/avatars.js';

const grid = document.getElementById('members');
const status = document.getElementById('status');
const more = document.getElementById('more');

let cursor = '';
let busy = false;

async function load() {
  if (busy) return;

  busy = true;
  more.disabled = true;
  grid.setAttribute('aria-busy','true');
  status.textContent = 'Loading members...';

  try {
    const response = await fetch('/api/members?after='+encodeURIComponent(cursor),{
      cache:'no-store',
      signal:AbortSignal.timeout(15000)
    });

    if (response.status === 401) {
      location.replace('/login');
      return;
    }

    const data = await response.json();

    if (!response.ok || !Array.isArray(data.members)) {
      throw new Error(data.error || 'Could not load members.');
    }

    for (const member of data.members) {
      const card = document.createElement('article');
      card.className = 'member';

      const avatar = new Image(80,120);
      avatar.alt = member.username+"'s character";

      const details = document.createElement('div');
      const name = document.createElement('h2');
      name.textContent = member.username;

      const joined = document.createElement('p');
      joined.textContent = 'Joined';

      const time = document.createElement('time');
      time.textContent = dateText(member.joinedAt);

      if (member.joinedAt && !Number.isNaN(new Date(member.joinedAt).getTime())) {
        time.dateTime = new Date(member.joinedAt).toISOString();
      }

      joined.append(time);
      details.append(name,joined);
      card.append(avatar,details);
      grid.append(card);

      paintAvatar(avatar,member.bodyColors,member.username,member.material);
    }

    cursor = data.nextCursor || '';
    more.hidden = !cursor;
    more.textContent = 'Load more';
    status.textContent = grid.children.length ? '' : 'No members yet.';
  } catch (error) {
    status.textContent = error.message;
    more.hidden = false;
    more.textContent = 'Try again';
  } finally {
    busy = false;
    more.disabled = false;
    grid.setAttribute('aria-busy','false');
  }
}

more.addEventListener('click',load);
load();

