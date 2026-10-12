import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createRadioHolder,createRadioAudio} from './radio-tools.js?v=3';
import {isUserSongId,songAudioUrl} from './songs.js';

export const BOOMBOX_SLOT = 11;

const OWNERS = ['gnarpy', 'bob', 'bustus'];

export const canUseBoombox = name =>
  typeof name === 'string' && OWNERS.includes(name.trim().toLowerCase());

export const SONGS = [
  {id: 'town-talk-remastered', title: 'Town Talk Remastered', note: 'Gerhard Narholz', url: '/assets/boombox/town-talk-remastered.mp3'},
  {id: 'prima-bossa-nova', title: 'Prima Bossa Nova', note: 'Anthony Mawer', url: '/assets/boombox/prima-bossa-nova.mp3'},
  {id: 'lazy-sunday', title: 'Lazy Sunday', note: 'Duncan Lamont', url: '/assets/boombox/lazy-sunday.mp3'},
  {id: 'cipher', title: 'Cipher', note: 'Kevin MacLeod', url: '/assets/boombox/cipher.mp3'},
  {id: 'waltzing-flutes', title: 'Waltzing Flutes', note: 'Manfred Minnich', url: '/assets/boombox/waltzing-flutes.mp3'},
  {id: 'forgive-me-slowed', title: 'Forgive Me (slowed)', note: 'd2s1', url: '/assets/boombox/forgive-me-slowed.mp3'},
  {id: 'calm-before-the-storm', title: 'Calm Before the Storm', note: 'Lith2ium', url: '/assets/boombox/calm-before-the-storm.mp3'},
  {id: 'jersey-nova', title: 'Jersey Nova', note: 'REGRETEVATOR OST', url: '/secret-button/regretevator-ost.mp3'},
  {id: 'raining-tacos', title: "It's Raining Tacos", note: '', url: '/assets/boombox/its-raining-tacos.mp3'}
];

const songFor = id => SONGS.find(item => item.id === id) || (isUserSongId(id) ? {id, title: 'Community song', note: '', url: songAudioUrl(id)} : null);

function syncCommunity(songs) {
  for (let i = SONGS.length - 1; i >= 0; i--) if (SONGS[i].community) SONGS.splice(i, 1);
  SONGS.push(...songs);
}

async function fetchCommunitySongs() {
  try {
    const response = await fetch('/api/catalog/songs', {cache: 'no-store', signal: AbortSignal.timeout(8000)});
    if (!response.ok) return null;
    const data = await response.json();
    return (Array.isArray(data.songs) ? data.songs : [])
      .filter(song => isUserSongId(song.id) && typeof song.title === 'string' && song.title)
      .map(song => ({id: song.id, title: song.title.slice(0, 40), note: typeof song.artist === 'string' ? song.artist.slice(0, 40) : '', url: songAudioUrl(song.id), community: true}));
  } catch {
    return null;
  }
}

const MODEL_URL = '/assets/boombox/music-radio.glb?v=1';
const VOLUME_KEY = 'epikblox.boombox.volume';

function readVolume() {
  try {
    const stored = localStorage.getItem(VOLUME_KEY);
    const value = stored === null ? NaN : Number(stored);
    return value >= 0 && value <= 1 ? value : 0.8;
  } catch {
    return 0.8;
  }
}

function saveVolume(value) {
  try {
    localStorage.setItem(VOLUME_KEY, String(value));
  } catch {
    return;
  }
}

function createPanel({onSong, onStop, onLoop, onVolume, resetInput, volume, loop}) {
  const style = document.createElement('style');
  style.textContent = `
    #boombox-panel{position:fixed;left:max(12px,env(safe-area-inset-left));top:50%;transform:translateY(-50%);z-index:9;width:214px;max-height:calc(100dvh - 190px);overflow:auto;box-sizing:border-box;background:#3338;border:2px solid #333;color:#fff;font:14px EpikFont,Arial,sans-serif;user-select:none;-webkit-user-select:none;touch-action:manipulation}
    #boombox-panel [hidden],#boombox-panel[hidden]{display:none!important}
    #boombox-panel header{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;background:#f5cd30;color:#111;font-size:15px}
    #boombox-panel .boombox-songs{display:flex;flex-direction:column;gap:3px;padding:6px;max-height:min(220px,35dvh);overflow-y:scroll;overflow-x:hidden;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-color:#ccc #333;touch-action:pan-y}
    #boombox-panel .boombox-songs>button{flex:0 0 auto;min-height:44px;overflow-wrap:anywhere}
    #boombox-panel .boombox-songs::-webkit-scrollbar{width:12px}
    #boombox-panel .boombox-songs::-webkit-scrollbar-track{background:#333}
    #boombox-panel .boombox-songs::-webkit-scrollbar-thumb{background:#ccc;border:2px solid #333;border-radius:4px}
    #boombox-panel .boombox-songs>button:disabled{color:#ddd;background:#333b;cursor:default}
    #boombox-panel button{font:inherit;color:#fff;background:#8887;border:2px solid transparent;padding:6px 8px;cursor:pointer;text-align:left;touch-action:manipulation}
    #boombox-panel button:focus-visible{outline:2px solid #fff;outline-offset:-2px}
    #boombox-panel .boombox-collapse{padding:2px 8px;color:#111;border-color:#555;background:#eee}
    #boombox-panel button[aria-pressed=true]{border-color:#f5f500;background:#777a}
    #boombox-panel .boombox-title{display:block}
    #boombox-panel .boombox-note{display:block;font-size:11px;opacity:.8}
    #boombox-panel .boombox-row{display:flex;gap:4px;align-items:center;padding:0 6px 6px}
    #boombox-panel .boombox-row button{flex:1;text-align:center}
    #boombox-panel .boombox-volume span{flex:1}
    #boombox-panel .boombox-volume button{flex:0 0 32px;padding:4px 0}
    #boombox-panel .boombox-volume output{min-width:42px;text-align:center}
    #boombox-panel .boombox-now{margin:0;padding:0 8px 8px;min-height:1.2em;font-size:12px;overflow-wrap:anywhere}
    #boombox-panel .boombox-credit{margin:0;padding:0 8px 8px;font-size:11px;opacity:.7}
    @media(max-width:500px),(max-height:500px){#boombox-panel{top:64px;transform:none;width:172px;max-height:calc(100dvh - 220px);font-size:12px}}
  `;
  document.head.append(style);

  const root = document.createElement('aside');
  root.id = 'boombox-panel';
  root.hidden = true;
  root.setAttribute('aria-label', 'Boombox');

  const header = document.createElement('header');
  header.textContent = 'Boombox';

  const list = document.createElement('div');
  list.className = 'boombox-songs';
  list.id = 'boombox-songs';
  list.setAttribute('aria-label','Songs');
  list.tabIndex = 0;
  const collapse = document.createElement('button');
  collapse.type = 'button';
  collapse.className = 'boombox-collapse';
  collapse.dataset.action = 'collapse';
  collapse.setAttribute('aria-controls',list.id);
  collapse.setAttribute('aria-expanded','true');
  collapse.setAttribute('aria-label','Minimize song list');
  collapse.textContent = '−';
  header.append(collapse);

  const buttons = new Map();

  function addSong(song) {
    if (buttons.has(song.id)) return;
    const button = document.createElement('button');
    if (song.community) button.dataset.community = '1';
    button.type = 'button';
    button.dataset.song = song.id;
    button.setAttribute('aria-pressed', 'false');
    button.disabled = !song.url;

    const title = document.createElement('span');
    title.className = 'boombox-title';
    title.textContent = song.title;
    button.append(title);

    if (song.note || !song.url) {
      const note = document.createElement('span');
      note.className = 'boombox-note';
      note.textContent = song.url ? song.note : 'Audio needed';
      button.append(note);
    }

    buttons.set(song.id, button);
    list.append(button);
  }

  for (const song of SONGS) addSong(song);

  function setCommunity(songs) {
    const wanted = new Set(songs.map(song => song.id));
    for (const [id, button] of buttons) {
      if (button.dataset.community && !wanted.has(id)) {
        button.remove();
        buttons.delete(id);
      }
    }
    for (const song of songs) addSong(song);
    painted = null;
    paintSongs(current);
  }

  const controls = document.createElement('div');
  controls.className = 'boombox-row';

  const stop = document.createElement('button');
  stop.type = 'button';
  stop.dataset.action = 'stop';
  stop.textContent = 'Stop';

  const repeat = document.createElement('button');
  repeat.type = 'button';
  repeat.dataset.action = 'loop';

  controls.append(stop, repeat);

  const levels = document.createElement('div');
  levels.className = 'boombox-row boombox-volume';

  const label = document.createElement('span');
  label.textContent = 'Volume';

  const down = document.createElement('button');
  down.type = 'button';
  down.dataset.action = 'down';
  down.setAttribute('aria-label', 'Volume down');
  down.textContent = '-';

  const percent = document.createElement('output');

  const up = document.createElement('button');
  up.type = 'button';
  up.dataset.action = 'up';
  up.setAttribute('aria-label', 'Volume up');
  up.textContent = '+';

  levels.append(label, down, percent, up);

  const now = document.createElement('p');
  now.className = 'boombox-now';
  now.setAttribute('role', 'status');

  const credit = document.createElement('p');
  credit.className = 'boombox-credit';
  credit.textContent = 'Thanks Doodley for the idea and the model';
  const musicCredit=document.createElement('a');
  musicCredit.href='/assets/boombox/credits.html';
  musicCredit.target='_blank';musicCredit.rel='noopener';
  musicCredit.textContent='Music credits';musicCredit.style.color='inherit';
  credit.append(document.createElement('br'),musicCredit);

  root.append(header, list, controls, levels, now, credit);
  document.body.append(root);

  let looping = loop;
  let level = volume;
  let painted = null;
  let current = null;

  function paintControls() {
    repeat.textContent = 'Loop: ' + (looping ? 'On' : 'Off');
    repeat.setAttribute('aria-pressed', String(looping));
    percent.textContent = Math.round(level * 100) + '%';
  }

  function paintSongs(info) {
    current = info;
    const key = info ? info.song + ':' + info.n : '';
    if (key === painted) return;
    painted = key;

    for (const [id, button] of buttons) {
      button.setAttribute('aria-pressed', String(info?.song === id));
    }

    const song = info ? songFor(info.song) : null;
    now.textContent = song?.url ? 'Now playing: ' + song.title : song ? 'Audio needed: ' + song.title : 'Nothing playing';
  }

  root.addEventListener('pointerdown', event => event.stopPropagation());
  root.addEventListener('wheel', event => event.stopPropagation(), {passive:true});
  root.addEventListener('keydown', event => event.stopPropagation());

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;

    if (button.dataset.action === 'collapse') {
      list.hidden = !list.hidden;
      collapse.setAttribute('aria-expanded',String(!list.hidden));
      collapse.setAttribute('aria-label',list.hidden?'Expand song list':'Minimize song list');
      collapse.textContent = list.hidden ? '+' : '−';
    } else if (button.dataset.song) {
      onSong(button.dataset.song);
    } else if (button.dataset.action === 'stop') {
      onStop();
    } else if (button.dataset.action === 'loop') {
      looping = !looping;
      paintControls();
      onLoop(looping);
    } else if (button.dataset.action === 'down' || button.dataset.action === 'up') {
      const step = button.dataset.action === 'up' ? 0.1 : -0.1;
      level = Math.min(1, Math.max(0, Math.round((level + step) * 10) / 10));
      paintControls();
      onVolume(level);
    }
  });

  paintControls();
  paintSongs(null);

  return {
    get looping() {
      return looping;
    },
    setCommunity,
    show(info) {
      root.hidden = false;
      paintSongs(info);
    },
    notice(text) {
      now.textContent = text;
    },
    hide() {
      root.hidden = true;
    },
    destroy() {
      root.remove();
      style.remove();
    }
  };
}

export function createBoombox({listener, sendTool, local, enabled, resetInput=()=>{}}) {
  const states = new Map();
  const waiting = new Set();
  let template = null;
  let loading = null;
  let volume = readVolume();
  let localInfo = null;
  let disposed = false;

  function ensureModel() {
    if (template) return Promise.resolve(template);

    loading ??= new GLTFLoader().loadAsync(MODEL_URL).then(gltf=>prepare(gltf.scene)).catch(error => {
      console.warn('Boombox model could not load:', error.message);
      loading = null;
      return null;
    });

    return loading;
  }

  function disposeModel(model) {
    const geometries = new Set(), materials = new Set(), textures = new Set();
    model?.traverse(object => {
      if (!object.isMesh) return;
      geometries.add(object.geometry);
      for (const material of [].concat(object.material)) {materials.add(material);if (material.map) textures.add(material.map);}
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) {texture.image?.close?.();texture.dispose();}
  }

  function prepare(model) {
    if (disposed) {disposeModel(model);return null;}
    model.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
      for (const material of [].concat(object.material)) {
        if (material.map) {
          material.map.magFilter = T.NearestFilter;
          material.map.colorSpace = T.SRGBColorSpace;
        }
      }
    });
    template = model;
    return model;
  }

  function seek(audio) {
    const element = audio.element;
    const length = element.duration;
    if (audio.age < 1 || !Number.isFinite(length) || length <= 0) return;
    element.currentTime = element.loop ? audio.age % length : Math.min(audio.age, length);
  }

  function play(audio) {
    audio.element.play().then(() => {
      waiting.delete(audio);
      if (audio.state.actor === local && audio.state.audio === audio) panel?.notice('Now playing: ' + audio.title);
    }).catch(error => {
      if (audio.state.audio !== audio) return;

      if (error?.name === 'NotAllowedError') {
        waiting.add(audio);
        if (audio.state.actor === local) panel?.notice('Click anywhere to start the music');
      } else if (error?.name !== 'AbortError') {
        console.warn('Boombox could not play:', error?.message);
      }
    });
  }

  function applyVolume(state) {
    state.audio?.source.setVolume(volume);
  }

  function retryWaiting() {
    for (const audio of [...waiting]) {
      waiting.delete(audio);
      if (audio.state.audio === audio) play(audio);
    }
  }

  function startAudio(state, song, info) {
    const element = new Audio();
    element.preload = 'auto';
    element.loop = info.loop !== false;
    element.src = song.url;
    const source = createRadioAudio(listener, element, volume);
    state.holder.add(source);

    const audio = {state, element, source, title: song.title, n: info.n, age: info.age || 0};
    element.addEventListener('loadedmetadata', () => seek(audio), {once: true});

    element.addEventListener('error', () => {
      console.warn('Boombox could not load', song.url);
      if (state.audio === audio && state.actor === local) panel?.notice('Could not load the song');
    });

    state.audio = audio;
    applyVolume(state);
    play(audio);
  }

  function stopAudio(state) {
    const audio = state.audio;
    if (!audio) return;

    state.audio = null;
    waiting.delete(audio);
    audio.element.pause();
    audio.source.disconnect();
    audio.source.gain.disconnect();
    audio.source.removeFromParent();
    audio.element.removeAttribute('src');
    audio.element.load();
  }

  function reconcile(state) {
    const info = state.info;

    if (!info) {
      stopAudio(state);
      return;
    }

    if (!state.holder) return;

    if (state.audio && state.audio.n === info.n) {
      state.audio.element.loop = info.loop !== false;
      return;
    }

    stopAudio(state);
    const song = songFor(info.song);
    if (song?.url) startAudio(state, song, info);
  }

  function attach(state) {
    if (!template) return;
    state.holder = createRadioHolder(state.actor, template, state.wanted);
    state.mode = state.holder ? state.wanted : null;
    reconcile(state);
  }

  function relocate(state) {
    const next = createRadioHolder(state.actor, template, state.wanted);
    if (!next) return;
    if (state.audio) next.add(state.audio.source);
    state.holder.removeFromParent();
    state.holder = next;
    state.mode = state.wanted;
  }

  function release(actor) {
    const state = states.get(actor);
    if (!state) return;

    stopAudio(state);
    state.holder?.removeFromParent();
    states.delete(actor);
  }

  const panel = enabled ? createPanel({
    volume,
    loop: true,
    resetInput,
    onSong: id => {
      if (localInfo?.song === id) sendTool({op: 'boombox', action: 'stop'});
      else sendTool({op: 'boombox', action: 'play', song: id, loop: panel.looping});
    },
    onStop: () => sendTool({op: 'boombox', action: 'stop'}),
    onLoop: value => {
      if (localInfo) sendTool({op: 'boombox', action: 'loop', loop: value});
    },
    onVolume: value => {
      volume = value;
      saveVolume(value);

      for (const state of states.values()) applyVolume(state);
    }
  }) : null;

  let songsAt = -Infinity;

  async function refreshSongs() {
    if (!panel || disposed || performance.now() - songsAt < 30000) return;
    songsAt = performance.now();
    const songs = await fetchCommunitySongs();
    if (!songs || disposed) {
      songsAt = -Infinity;
      return;
    }
    syncCommunity(songs);
    panel.setCommunity(songs);
  }

  if (enabled) {
    ensureModel();
    refreshSongs();
  }

  addEventListener('pointerdown', retryWaiting, {capture: true});
  addEventListener('keydown', retryWaiting, {capture: true});

  return {
    sync(actor, data) {
      if (disposed) return;
      const holding = data.equipped === BOOMBOX_SLOT && !data.dead;
      const carrying = !holding && !data.dead && !!data.boombox;
      let state = states.get(actor);

      if (!holding && !carrying) {
        if (state) release(actor);

        if (actor === local) {
          localInfo = null;
          panel?.hide();
        }

        return;
      }

      if (!state) {
        state = {actor, holder: null, mode: null, wanted: null, audio: null, info: null, loading: false, retryAt: 0};
        states.set(actor, state);
      }

      state.wanted = holding ? 'hand' : 'back';
      if (state.holder && state.mode !== state.wanted) relocate(state);

      if (!state.holder && !state.loading && performance.now() >= state.retryAt) {
        state.loading = true;
        ensureModel().then(model => {
          if (model && !disposed && states.get(actor) === state && !state.holder) attach(state);
        }).finally(() => {state.loading = false;state.retryAt = performance.now() + 5000;});
      }

      state.info = data.boombox || null;
      reconcile(state);

      if (actor === local) {
        localInfo = holding ? state.info : null;
        if (holding) {
          panel?.show(localInfo);
          refreshSongs();
        }
        else panel?.hide();
      }
    },

    remove(actor) {
      release(actor);
    },

    clear() {
      for (const actor of [...states.keys()]) release(actor);
      localInfo = null;
      panel?.hide();
    },

    destroy() {
      if (disposed) return;
      disposed = true;
      for (const actor of [...states.keys()]) release(actor);
      removeEventListener('pointerdown', retryWaiting, {capture: true});
      removeEventListener('keydown', retryWaiting, {capture: true});
      panel?.destroy();
      disposeModel(template);
      template = null;
    }
  };
}
