import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

const song = {id: '123e4567-e89b-12d3-a456-426614174000', title: 'Test Song', artist: 'Tester', start: 30, end: 75, audioUrl: '/a.mp3'};

async function setup(markup = '<div id="slot"></div><div class="friend-options"><div class="friend-options-items"><a>Inventory</a></div></div>') {
  const dom = new JSDOM('<!doctype html><body>' + markup + '</body>', {url: 'https://example.test/users/12'});
  const {window} = dom;
  const played = [];
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.MutationObserver = window.MutationObserver;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.Audio = class {
    constructor() {
      this.paused = true;
      this.currentTime = 0;
      this.duration = 200;
      this.volume = 1;
      this.listeners = {};
    }
    addEventListener(name, fn) {
      (this.listeners[name] ||= []).push(fn);
    }
    play() {
      this.paused = false;
      played.push(this.currentTime);
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {}
    load() {}
  };
  const module = await import('../epikblox-blank/public/profile-song.js?' + Math.random());
  return {window, module, played};
}

test('the song panel plays the chosen clip and adds disable to the existing menu', async () => {
  const {window, module, played} = await setup();
  const handle = module.mountProfileSong({container: window.document.getElementById('slot'), menu: () => window.document.querySelector('.friend-options-items'), song, canEdit: false});
  assert.ok(handle);
  assert.match(window.document.getElementById('slot').textContent, /Test Song/);
  assert.match(window.document.getElementById('slot').textContent, /0:30 \u2013 1:15/);
  assert.deepEqual(played, [30]);
  const labels = [...window.document.querySelectorAll('.friend-options-items button')].map(item => item.textContent);
  assert.deepEqual(labels, ['Disable profile songs']);
  window.document.querySelector('.friend-options-items button').click();
  assert.equal(window.localStorage.getItem('epikblox.profileSong.disabled'), '1');
  assert.match(window.document.getElementById('slot').textContent, /turned off/);
  assert.equal(window.document.querySelector('.friend-options-items button').textContent, 'Enable profile songs');
});

test('owners get set, change and remove items; visitors without a song see nothing', async () => {
  const {window, module} = await setup();
  module.mountProfileSong({container: window.document.getElementById('slot'), menu: () => window.document.querySelector('.friend-options-items'), song, canEdit: true});
  const labels = [...window.document.querySelectorAll('.friend-options-items button')].map(item => item.textContent);
  assert.deepEqual(labels, ['Disable profile songs', 'Change profile song', 'Remove profile song']);
  const second = await setup();
  const hidden = second.module.mountProfileSong({container: second.window.document.getElementById('slot'), menu: () => second.window.document.querySelector('.friend-options-items'), song: null, canEdit: false});
  assert.equal(hidden.root.hidden, true);
  assert.equal(second.window.document.querySelectorAll('.friend-options-items button').length, 0);
});

test('the menu items wait for the menu to be created', async () => {
  const {window, module} = await setup('<div id="slot"></div>');
  module.mountProfileSong({container: window.document.getElementById('slot'), menu: () => window.document.querySelector('.friend-options-items'), song, canEdit: false});
  const menu = window.document.createElement('div');
  menu.className = 'friend-options-items';
  window.document.body.append(menu);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(menu.querySelectorAll('button').length, 1);
});
