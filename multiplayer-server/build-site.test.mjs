import test from 'node:test';
import assert from 'node:assert/strict';
import {access, mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {buildSite} from './build-site.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = join(root, 'public');
async function filesAt(directory) {
  const result = [];
  for (const item of await readdir(directory, {withFileTypes:true})) {
    if (item.name === 'vendor') continue;
    const path = join(directory, item.name);
    if (item.isDirectory()) result.push(...await filesAt(path));
    else result.push(path);
  }
  return result;
}

test('the whole hosted site and classic game assets are included', async () => {
  const files = await filesAt(publicRoot);
  assert.ok(files.length >= 133, 'The full site snapshot must be present.');
  for (const page of ['home','login','signup','games','catalog','character','characters','members','forums','news','parents','account','about','privacy','terms','forgot','play/test','play/buildings']) {
    await access(join(publicRoot, page, 'index.html'));
  }
  for (const asset of ['superball.json','SuperballBoing.wav','rocketlauncher.glb','slingshot.glb','sword.glb']) {
    await access(join(publicRoot, 'assets/2008', asset));
  }
  const game = await readFile(join(publicRoot, 'game.js'), 'utf8');
  assert.match(game, /attachRightDragCamera/);
  assert.doesNotMatch(game, /epikLocation|epikAsset/);
});

test('hosted pages load libraries and media locally', async () => {
  for (const file of await filesAt(publicRoot)) {
    if (!/\.(?:html|js|css)$/.test(file)) continue;
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /workers\.dev|cloudflare|cdn\.jsdelivr\.net|youtube-nocookie/i, file);
    assert.doesNotMatch(text, /(?:src\s*=\s*["']|url\(\s*["']?)[ \t]*https?:\/\//i, file);
    if (file.endsWith('.html') && text.includes('</head>')) {
      assert.match(text, /src="\/browser-compat\.js"/, file);
    }
  }
  const home = await readFile(join(publicRoot, 'home/index.html'), 'utf8');
  assert.doesNotMatch(home, /<iframe/i);
  assert.match(home, /href="https:\/\/www\.youtube\.com\/watch/);
  const game = await readFile(join(publicRoot, 'game.js'), 'utf8');
  assert.match(game, /import\(\s*'\/vendor\/rapier\/rapier\.mjs'/);
});

test('vendor build works within the isolated Render service directory', async () => {
  const isolated = await mkdtemp(join(tmpdir(), 'epikblox-site-'));
  try {
    assert.deepEqual(await buildSite({root:isolated, dependencies:join(root, 'node_modules')}), {three:'0.180.0',rapier:'0.19.0'});
    for (const file of ['three/build/three.module.js','three/build/three.core.js','three/examples/jsm/loaders/FBXLoader.js','three/examples/jsm/controls/OrbitControls.js','rapier/rapier.mjs']) {
      await access(join(isolated, 'public/vendor', file));
    }
    const rapier = await readFile(join(isolated, 'public/vendor/rapier/rapier.mjs'), 'utf8');
    assert.doesNotMatch(rapier, /cdn\.jsdelivr\.net|workers\.dev/);
  } finally {
    await rm(isolated, {recursive:true,force:true});
  }
});
