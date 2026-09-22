import * as T from 'three';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';

export const BOOMBOX_SLOT = 11;

const OWNERS = ['gnarpy', 'bob', 'bustus'];

export const canUseBoombox = name =>
  typeof name === 'string' && OWNERS.includes(name.trim().toLowerCase());

export const SONGS = Object.freeze([
  {id: 'jersey-nova', title: 'Jersey Nova', note: 'REGRETEVATOR OST', url: '/secret-button/regretevator-ost.mp3'},
  {id: 'raining-tacos', title: "It's Raining Tacos", note: '', url: '/assets/boombox/its-raining-tacos.mp3'}
]);

const MODEL_URL = '/assets/boombox/Music_Radio.fbx';
const VOLUME_KEY = 'epikblox.boombox.volume';

const AXIS_Y = new T.Vector3(0, 1, 0);
const AXIS_Z = new T.Vector3(0, 0, 1);
const ARM_RAISE = T.MathUtils.degToRad(118);
const RAISED = new T.Quaternion().setFromAxisAngle(AXIS_Z, -ARM_RAISE);
const HELD_AT = new T.Vector3(-2.35, 2.05, 0.45);
const HELD_SIZE = 2.6;
const FULL_VOLUME_RANGE = 15;
const HEARING_RANGE = 110;

function falloff(distance) {
  if (distance <= FULL_VOLUME_RANGE) return 1;
  if (distance >= HEARING_RANGE) return 0;
  const t = (HEARING_RANGE - distance) / (HEARING_RANGE - FULL_VOLUME_RANGE);
  return t * t;
}

function fallbackModel() {
  const body = new T.MeshPhongMaterial({color: 0x161616});
  const speaker = new T.MeshPhongMaterial({color: 0x4a4a4a});
  const unit = new T.Group();
  unit.name = 'BoomboxModel';

  const box = new T.Mesh(new T.BoxGeometry(1, 0.44, 0.25), body);
  unit.add(box);

  for (const x of [-0.28, 0.28]) {
    const cone = new T.Mesh(new T.CylinderGeometry(0.15, 0.15, 0.04, 16), speaker);
    cone.rotation.x = Math.PI / 2;
    cone.position.set(x, 0, -0.13);
    unit.add(cone);
  }

  const handle = new T.Mesh(new T.BoxGeometry(0.5, 0.05, 0.06), body);
  handle.position.y = 0.3;
  unit.add(handle);

  for (const x of [-0.22, 0.22]) {
    const post = new T.Mesh(new T.BoxGeometry(0.05, 0.13, 0.06), body);
    post.position.set(x, 0.26, 0);
    unit.add(post);
  }

  unit.traverse(object => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  return unit;
}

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

function placeHolder(holder, bone) {
  const inverse = RAISED.clone().invert();
  holder.position.copy(HELD_AT).sub(bone.position).applyQuaternion(inverse);
  holder.quaternion.copy(inverse).multiply(new T.Quaternion().setFromAxisAngle(AXIS_Y, Math.PI));
  holder.scale.setScalar(HELD_SIZE);
}

function createPanel({onSong, onStop, onLoop, onVolume, volume, loop}) {
  const style = document.createElement('style');
  style.textContent = `
    #boombox-panel{position:fixed;left:max(12px,env(safe-area-inset-left));top:50%;transform:translateY(-50%);z-index:9;width:214px;max-height:calc(100dvh - 190px);overflow:auto;box-sizing:border-box;background:#3338;border:2px solid #333;color:#fff;font:14px EpikFont,Arial,sans-serif;user-select:none;-webkit-user-select:none;touch-action:manipulation}
    #boombox-panel[hidden]{display:none}
    #boombox-panel header{padding:5px 8px;background:#f5cd30;color:#111;font-size:15px}
    #boombox-panel .boombox-songs{display:flex;flex-direction:column;gap:3px;padding:6px}
    #boombox-panel button{font:inherit;color:#fff;background:#8887;border:2px solid transparent;padding:6px 8px;cursor:pointer;text-align:left;touch-action:manipulation}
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

  const buttons = new Map();

  for (const song of SONGS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.song = song.id;
    button.setAttribute('aria-pressed', 'false');

    const title = document.createElement('span');
    title.className = 'boombox-title';
    title.textContent = song.title;
    button.append(title);

    if (song.note) {
      const note = document.createElement('span');
      note.className = 'boombox-note';
      note.textContent = song.note;
      button.append(note);
    }

    buttons.set(song.id, button);
    list.append(button);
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

  root.append(header, list, controls, levels, now, credit);
  document.body.append(root);

  let looping = loop;
  let level = volume;
  let painted = '';

  function paintControls() {
    repeat.textContent = 'Loop: ' + (looping ? 'On' : 'Off');
    repeat.setAttribute('aria-pressed', String(looping));
    percent.textContent = Math.round(level * 100) + '%';
  }

  function paintSongs(info) {
    const key = info ? info.song + ':' + info.n : '';
    if (key === painted) return;
    painted = key;

    for (const [id, button] of buttons) {
      button.setAttribute('aria-pressed', String(info?.song === id));
    }

    const song = info ? SONGS.find(item => item.id === info.song) : null;
    now.textContent = song ? 'Now playing: ' + song.title : 'Nothing playing';
  }

  root.addEventListener('mousedown', event => event.preventDefault());
  root.addEventListener('pointerdown', event => event.stopPropagation());

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;

    if (button.dataset.song) {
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

export function createBoombox({sendTool, local, enabled}) {
  const states = new Map();
  const waiting = new Set();
  let template = null;
  let loading = null;
  let volume = readVolume();
  let localInfo = null;

  function ensureModel() {
    if (template) return Promise.resolve(template);

    loading ??= new FBXLoader().loadAsync(MODEL_URL).then(prepare).catch(error => {
      console.warn('Boombox model could not load:', error.message);
      template = fallbackModel();
      return template;
    });

    return loading;
  }

  function prepare(fbx) {
    const box = new T.Box3().setFromObject(fbx);
    const size = box.getSize(new T.Vector3());
    const center = box.getCenter(new T.Vector3());
    fbx.position.sub(center);

    fbx.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;

      for (const material of [].concat(object.material)) {
        material.side = T.DoubleSide;

        if (material.map) {
          material.map.magFilter = T.NearestFilter;
          material.map.colorSpace = T.SRGBColorSpace;
        }
      }
    });

    const unit = new T.Group();
    unit.name = 'BoomboxModel';
    unit.scale.setScalar(1 / size.x);
    unit.add(fbx);
    template = unit;
    return unit;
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

  function distanceTo(state) {
    return state.actor === local ? 0 : state.actor.root.position.distanceTo(local.root.position);
  }

  function applyVolume(state) {
    const audio = state.audio;
    if (!audio) return;
    audio.element.volume = Math.min(1, Math.max(0, volume * falloff(distanceTo(state))));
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

    const audio = {state, element, title: song.title, n: info.n, age: info.age || 0};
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
    audio.element.removeAttribute('src');
    audio.element.load();
  }

  function reconcile(state) {
    const info = state.info;

    if (!info) {
      stopAudio(state);
      return;
    }

    if (state.audio && state.audio.n === info.n) {
      state.audio.element.loop = info.loop !== false;
      return;
    }

    stopAudio(state);
    const song = SONGS.find(item => item.id === info.song);
    if (song) startAudio(state, song, info);
  }

  function attach(state) {
    const bone = state.actor.model.getObjectByName('RightShoulder');
    if (!bone || !template) return;

    const holder = new T.Group();
    holder.name = 'Boombox';
    holder.userData.gameTool = true;
    holder.add(template.clone(true));
    placeHolder(holder, bone);
    bone.add(holder);

    state.bone = bone;
    state.holder = holder;
    reconcile(state);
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

  if (enabled) ensureModel();

  addEventListener('pointerdown', retryWaiting, {capture: true});
  addEventListener('keydown', retryWaiting, {capture: true});

  return {
    sync(actor, data) {
      const holding = data.equipped === BOOMBOX_SLOT && !data.dead;
      let state = states.get(actor);

      if (!holding) {
        if (state) release(actor);

        if (actor === local) {
          localInfo = null;
          panel?.hide();
        }

        return;
      }

      if (!state) {
        state = {actor, bone: null, holder: null, audio: null, info: null, blend: 0};
        states.set(actor, state);

        ensureModel().then(model => {
          if (model && states.get(actor) === state && !state.holder) attach(state);
        });
      }

      state.info = data.boombox || null;
      reconcile(state);

      if (actor === local) {
        localInfo = state.info;
        panel?.show(localInfo);
      }
    },

    update(dt) {
      for (const state of states.values()) {
        applyVolume(state);
        if (!state.holder) continue;
        state.blend = Math.min(1, state.blend + dt * 8);
        state.bone.quaternion.slerp(RAISED, state.blend);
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
      for (const actor of [...states.keys()]) release(actor);
      removeEventListener('pointerdown', retryWaiting, {capture: true});
      removeEventListener('keydown', retryWaiting, {capture: true});
      panel?.destroy();
    }
  };
}
