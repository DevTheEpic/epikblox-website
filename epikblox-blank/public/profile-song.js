const DISABLED_KEY = 'epikblox.profileSong.disabled';
const VOLUME_KEY = 'epikblox.profileSong.volume';
const STYLE_HREF = '/profile-song.css?v=1';
const unlockEvents = ['pointerdown', 'mousedown', 'touchend', 'click', 'keydown'];

const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {}
  }
};

export const isProfileSongDisabled = () => storage.get(DISABLED_KEY) === '1';
export const setProfileSongDisabled = value => storage.set(DISABLED_KEY, value ? '1' : null);

const savedVolume = () => {
  const value = Number(storage.get(VOLUME_KEY));
  return Number.isFinite(value) && storage.get(VOLUME_KEY) !== null ? Math.min(1, Math.max(0, value)) : 0.5;
};

export function parseTime(text) {
  const value = String(text ?? '').trim();
  if (!value) return NaN;
  const parts = value.split(':');
  if (parts.length > 3 || parts.some(part => !/^\d+(\.\d+)?$/.test(part.trim()))) return NaN;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

export function formatTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const whole = Math.floor(safe);
  const tenths = Math.round((safe - whole) * 10);
  const base = Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  return tenths && tenths < 10 ? base + '.' + tenths : base;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className = 'button') {
  const node = element('button', className, label);
  node.type = 'button';
  return node;
}

function ensureStyles() {
  if (document.querySelector('link[data-profile-song-style]')) return;
  const link = element('link');
  link.rel = 'stylesheet';
  link.href = STYLE_HREF;
  link.dataset.profileSongStyle = '';
  document.head.append(link);
}

export function createClipPlayer({url, start, end, volume = 0.5}) {
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.src = url;
  audio.volume = volume;
  const listeners = new Set();
  let frame = 0;
  let wanted = false;

  const limit = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? Math.min(end, audio.duration) : end);
  const begin = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? Math.min(start, Math.max(0, audio.duration - 1)) : start);
  const emit = () => listeners.forEach(listener => listener());

  const tick = () => {
    frame = 0;
    if (audio.paused) return;
    if (audio.currentTime >= limit() - 0.03) audio.currentTime = begin();
    emit();
    frame = requestAnimationFrame(tick);
  };

  audio.addEventListener('loadedmetadata', () => {
    if (audio.currentTime < begin() || audio.currentTime >= limit()) audio.currentTime = begin();
    emit();
  });
  audio.addEventListener('play', () => {
    if (!frame) frame = requestAnimationFrame(tick);
    emit();
  });
  audio.addEventListener('pause', emit);
  audio.addEventListener('ended', () => {
    audio.currentTime = begin();
    if (wanted) audio.play().catch(() => {});
  });

  return {
    audio,
    get playing() {
      return !audio.paused;
    },
    get position() {
      return Math.min(Math.max(audio.currentTime, begin()), limit());
    },
    get length() {
      return Math.max(0.1, limit() - begin());
    },
    get duration() {
      return Number.isFinite(audio.duration) ? audio.duration : NaN;
    },
    get progress() {
      return Math.min(1, Math.max(0, (this.position - begin()) / this.length));
    },
    play() {
      wanted = true;
      if (audio.currentTime < begin() || audio.currentTime >= limit()) audio.currentTime = begin();
      return audio.play();
    },
    pause() {
      wanted = false;
      audio.pause();
    },
    seekToClipStart() {
      audio.currentTime = begin();
    },
    setVolume(value) {
      audio.volume = Math.min(1, Math.max(0, value));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      wanted = false;
      cancelAnimationFrame(frame);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      listeners.clear();
    }
  };
}

async function requestJson(path, options) {
  const response = await fetch(path, {credentials: 'same-origin', ...options});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

export function mountProfileSong({container, menu = null, song = null, canEdit = false}) {
  if (!container) return null;
  ensureStyles();

  let current = song;
  let player = null;
  let editor = null;
  let unlock = null;
  let menuOpen = false;
  let ownMenu = null;
  let ownMenuToggle = null;

  const root = element('section', 'section profile-song');
  const bar = element('div', 'profile-song-bar');
  bar.append(element('h3', 'profile-song-heading', 'Profile Song'));
  const body = element('div', 'profile-song-body');
  root.append(bar, body);

  const items = [];
  const visibility = new Map();
  let host = null;
  let waitObserver = null;
  let waitTimer = 0;

  function setMenuOpen(open) {
    menuOpen = open;
    if (ownMenu) {
      ownMenu.hidden = !open;
      ownMenuToggle.setAttribute('aria-expanded', String(open));
    }
  }

  const syncItems = () => {
    if (!host) return;
    items.forEach(item => item.remove());
    items.forEach(item => {
      if (visibility.get(item) !== false) host.append(item);
    });
  };

  const setItem = (item, label, visible = true) => {
    if (label !== null) item.textContent = label;
    visibility.set(item, visible);
  };

  const addItem = (label, handler) => {
    const item = button(label, 'profile-song-menu-item');
    item.setAttribute('role', 'menuitem');
    item.onclick = () => {
      setMenuOpen(false);
      host?.closest('details')?.removeAttribute('open');
      handler();
    };
    items.push(item);
    return item;
  };

  const onDocumentClick = event => {
    if (menuOpen && ownMenu && !root.contains(event.target)) setMenuOpen(false);
  };
  document.addEventListener('click', onDocumentClick);

  const refresh = () => (editor ? editor.close() : render());

  const toggleItem = addItem('', () => {
    setProfileSongDisabled(!isProfileSongDisabled());
    refresh();
  });
  const changeItem = canEdit ? addItem('', () => openEditor()) : null;
  const removeItem = canEdit
    ? addItem('Remove profile song', async () => {
        try {
          await requestJson('/api/profile-song', {method: 'DELETE'});
          current = null;
          refresh();
        } catch (error) {
          flash(error.message);
        }
      })
    : null;

  const resolveMenu = () => (typeof menu === 'function' ? menu() : menu);

  function useOwnMenu() {
    ownMenu = element('div', 'profile-song-menu');
    ownMenu.hidden = true;
    ownMenuToggle = button('\u22EF', 'profile-song-menu-toggle');
    ownMenuToggle.setAttribute('aria-label', 'Profile song options');
    ownMenuToggle.setAttribute('aria-haspopup', 'menu');
    ownMenuToggle.setAttribute('aria-expanded', 'false');
    ownMenuToggle.onclick = () => setMenuOpen(!menuOpen);
    bar.append(ownMenuToggle);
    root.append(ownMenu);
    host = ownMenu;
    syncItems();
  }

  const stopWaiting = () => {
    waitObserver?.disconnect();
    waitObserver = null;
    clearTimeout(waitTimer);
  };

  const firstHost = resolveMenu();
  if (firstHost) {
    host = firstHost;
  } else if (menu === null) {
    useOwnMenu();
  } else {
    waitObserver = new MutationObserver(() => {
      const target = resolveMenu();
      if (!target) return;
      stopWaiting();
      host = target;
      syncItems();
    });
    waitObserver.observe(document.body, {childList: true, subtree: true});
    waitTimer = setTimeout(() => {
      stopWaiting();
      if (!host) useOwnMenu();
    }, 5000);
  }

  const status = element('p', 'profile-song-status');
  status.setAttribute('role', 'status');

  function flash(message) {
    status.textContent = message;
  }

  function stopPlayer() {
    if (unlock) {
      unlockEvents.forEach(name => document.removeEventListener(name, unlock, true));
      unlock = null;
    }
    player?.destroy();
    player = null;
  }

  function armAutoplay() {
    if (unlock) return;
    flash('Click anywhere on the page to start the song.');
    unlock = () => {
      unlockEvents.forEach(name => document.removeEventListener(name, unlock, true));
      unlock = null;
      status.textContent = '';
      if (player && !player.playing && !isProfileSongDisabled()) player.play().catch(() => {});
    };
    unlockEvents.forEach(name => document.addEventListener(name, unlock, true));
  }

  function renderPlayer() {
    stopPlayer();
    const title = element('strong', 'profile-song-title', current.title);
    const artist = element('span', 'profile-song-artist', current.artist ? 'by ' + current.artist : '');
    const range = element('span', 'profile-song-range', 'Plays ' + formatTime(current.start) + ' \u2013 ' + formatTime(current.end));
    const info = element('div', 'profile-song-info');
    info.append(title, artist, range);

    const toggle = button('Play', 'button profile-song-toggle');
    const meter = element('div', 'profile-song-meter');
    meter.setAttribute('role', 'progressbar');
    meter.setAttribute('aria-label', 'Song progress');
    meter.setAttribute('aria-valuemin', '0');
    meter.setAttribute('aria-valuemax', '100');
    const fill = element('div', 'profile-song-fill');
    meter.append(fill);
    const clock = element('span', 'profile-song-clock', '0:00');

    const volume = element('input', 'profile-song-volume');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '1';
    volume.step = '0.05';
    volume.value = String(savedVolume());
    volume.setAttribute('aria-label', 'Profile song volume');

    const controls = element('div', 'profile-song-controls');
    controls.append(toggle, meter, clock, volume);
    body.append(info, controls);

    player = createClipPlayer({url: current.audioUrl, start: current.start, end: current.end, volume: Number(volume.value)});
    const paint = () => {
      toggle.textContent = player.playing ? 'Pause' : 'Play';
      fill.style.width = (player.progress * 100).toFixed(1) + '%';
      meter.setAttribute('aria-valuenow', String(Math.round(player.progress * 100)));
      clock.textContent = formatTime(player.position - current.start) + ' / ' + formatTime(player.length);
    };
    player.onChange(paint);
    player.audio.addEventListener('error', () => flash('This song could not be loaded.'));
    paint();

    toggle.onclick = () => {
      if (player.playing) player.pause();
      else player.play().catch(() => flash('Your browser blocked playback. Press Play again.'));
    };
    volume.oninput = () => {
      player.setVolume(Number(volume.value));
      storage.set(VOLUME_KEY, volume.value);
    };

    const tryAutoplay = () => {
      if (player && !player.playing && !isProfileSongDisabled()) player.play().catch(() => armAutoplay());
    };
    player.audio.addEventListener('canplay', tryAutoplay, {once: true});
    tryAutoplay();
  }

  function render() {
    stopPlayer();
    body.replaceChildren();
    status.textContent = '';
    const disabled = isProfileSongDisabled();
    setItem(toggleItem, disabled ? 'Enable profile songs' : 'Disable profile songs', Boolean(current));
    if (changeItem) setItem(changeItem, current ? 'Change profile song' : 'Set profile song');
    if (removeItem) setItem(removeItem, null, Boolean(current));
    syncItems();

    if (!current && !canEdit) {
      root.hidden = true;
      return;
    }
    root.hidden = false;

    if (!current) {
      body.append(element('p', 'profile-song-empty', 'No profile song yet. Use the menu to pick one.'));
    } else if (disabled) {
      body.append(element('p', 'profile-song-empty', 'Profile songs are turned off. Open the menu to turn them back on.'));
    } else {
      renderPlayer();
    }
    body.append(status);
  }

  async function openEditor() {
    if (editor) return;
    stopPlayer();
    body.replaceChildren();

    const form = element('div', 'profile-song-editor');
    const songLabel = element('label', '', 'Song');
    const select = element('select', 'profile-song-select');
    select.append(new Option('Loading songs\u2026', ''));
    select.disabled = true;
    songLabel.append(select);

    const startInput = element('input', 'profile-song-time');
    startInput.type = 'text';
    startInput.inputMode = 'decimal';
    startInput.placeholder = '0:00';
    startInput.value = current ? formatTime(current.start) : '0:00';
    const endInput = element('input', 'profile-song-time');
    endInput.type = 'text';
    endInput.inputMode = 'decimal';
    endInput.placeholder = '0:30';
    endInput.value = current ? formatTime(current.end) : '0:30';

    const startLabel = element('label', '', 'Start (minutes:seconds)');
    startLabel.append(startInput);
    const endLabel = element('label', '', 'End (minutes:seconds)');
    endLabel.append(endInput);
    const times = element('div', 'profile-song-times');
    times.append(startLabel, endLabel);

    const length = element('p', 'profile-song-length', '');
    const previewButton = button('Preview clip');
    const startHere = button('Set start to current time');
    const endHere = button('Set end to current time');
    const saveButton = button('Save');
    const cancelButton = button('Cancel');
    const message = element('p', 'profile-song-status');
    message.setAttribute('role', 'status');
    const actions = element('div', 'profile-song-actions');
    actions.append(previewButton, startHere, endHere);
    const footer = element('div', 'profile-song-actions');
    footer.append(saveButton, cancelButton);
    form.append(songLabel, times, length, actions, footer, message);
    body.append(form);
    root.scrollIntoView?.({behavior: 'smooth', block: 'start'});

    let preview = null;
    let audioProbe = null;

    const closeEditor = () => {
      preview?.destroy();
      audioProbe?.destroy();
      preview = null;
      audioProbe = null;
      editor = null;
      render();
    };
    editor = {close: closeEditor};

    const selectedUrl = () => (select.value ? '/api/catalog/songs/' + select.value + '/audio' : '');

    const probe = () => {
      audioProbe?.destroy();
      audioProbe = null;
      length.textContent = '';
      if (!select.value) return;
      audioProbe = createClipPlayer({url: selectedUrl(), start: 0, end: 36000});
      audioProbe.audio.addEventListener('loadedmetadata', () => {
        length.textContent = 'Song length: ' + formatTime(audioProbe.duration);
      });
    };

    const readRange = () => {
      const start = parseTime(startInput.value);
      const end = parseTime(endInput.value);
      if (!select.value) return {error: 'Choose a song.'};
      if (!Number.isFinite(start) || !Number.isFinite(end)) return {error: 'Use times like 1:15 or 75.'};
      if (end <= start) return {error: 'The end time must be after the start time.'};
      if (end - start < 1) return {error: 'The clip must be at least 1 second long.'};
      if (end - start > 600) return {error: 'The clip can be at most 10 minutes long.'};
      const duration = audioProbe?.duration;
      if (Number.isFinite(duration) && start >= duration) return {error: 'The start time is after the end of the song.'};
      return {start, end};
    };

    previewButton.onclick = () => {
      const range = readRange();
      if (range.error) {
        message.textContent = range.error;
        return;
      }
      message.textContent = '';
      if (preview?.playing) {
        preview.pause();
        previewButton.textContent = 'Preview clip';
        return;
      }
      preview?.destroy();
      preview = createClipPlayer({url: selectedUrl(), start: range.start, end: range.end, volume: savedVolume()});
      preview.onChange(() => {
        previewButton.textContent = preview?.playing ? 'Stop preview' : 'Preview clip';
      });
      preview.play().catch(() => {
        message.textContent = 'Your browser blocked playback. Try again.';
      });
    };

    startHere.onclick = () => {
      const time = preview?.audio.currentTime ?? audioProbe?.audio.currentTime;
      if (Number.isFinite(time)) startInput.value = formatTime(time);
    };
    endHere.onclick = () => {
      const time = preview?.audio.currentTime;
      if (Number.isFinite(time)) endInput.value = formatTime(time);
    };

    select.onchange = () => {
      preview?.destroy();
      preview = null;
      previewButton.textContent = 'Preview clip';
      probe();
    };

    saveButton.onclick = async () => {
      const range = readRange();
      if (range.error) {
        message.textContent = range.error;
        return;
      }
      saveButton.disabled = true;
      message.textContent = 'Saving\u2026';
      try {
        const data = await requestJson('/api/profile-song', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({songId: select.value, start: range.start, end: range.end})
        });
        current = data.profileSong;
        closeEditor();
      } catch (error) {
        message.textContent = error.message;
        saveButton.disabled = false;
      }
    };
    cancelButton.onclick = closeEditor;

    try {
      const data = await requestJson('/api/catalog/songs', {cache: 'no-store'});
      select.replaceChildren(new Option('Choose a song', ''));
      for (const entry of data.songs || []) {
        const label = entry.name + (entry.artist ? ' \u2013 ' + entry.artist : '') + (entry.creator?.name ? ' (uploaded by ' + entry.creator.name + ')' : '');
        select.append(new Option(label, entry.id));
      }
      if (current) select.value = current.id;
      select.disabled = false;
      if (!data.songs?.length) message.textContent = 'No songs yet. Upload an MP3 on the Create page first.';
      probe();
    } catch (error) {
      select.replaceChildren(new Option('Songs could not be loaded', ''));
      message.textContent = error.message;
    }
  }

  container.replaceChildren(root);
  render();

  return {
    root,
    setSong(next) {
      current = next;
      render();
    },
    destroy() {
      stopPlayer();
      stopWaiting();
      document.removeEventListener('click', onDocumentClick);
      editor?.close();
      items.forEach(item => item.remove());
      root.remove();
    }
  };
}

