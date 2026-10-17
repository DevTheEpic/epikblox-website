import {presentationAssets} from '../src/site-presentation.js';
import {buildPrivateEditor} from './build-build.mjs';
import {cp, mkdir, readdir, copyFile, readFile, writeFile, stat, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {installSiteFooters} from './site-footer.mjs';
import {installSiteNavigation} from './site-navigation.mjs';
import {installRadioAssets} from './radio-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');

await rm(output, {recursive: true, force: true});
await cp(join(root, 'epikblox-blank/public'), output, {recursive: true});
// Serve Home directly at / instead of an HTML redirect and a second page load.
await copyFile(join(output,'home','index.html'),join(output,'index.html'));

for (const name of ['test']) {
  const path = join(output, 'play', name);
  const entry = await stat(path).catch(() => null);
  if (!entry?.isFile()) continue;

  const html = await readFile(path, 'utf8');
  if (!/^\s*<!doctype html>/i.test(html)) {
    throw new Error('Expected HTML in play/' + name);
  }

  await rm(path);
  await mkdir(path, {recursive: true});
  await writeFile(join(path, 'index.html'), html);
}

const destination = join(output, 'src');
await mkdir(destination, {recursive: true});

for (const name of [
  'Avatar.fbx',
  'Avatar-2008.glb',
  'Face.webp',
  'Frown.webp',
  'Logo.png',
  'Plain Sky.png'
]) {
  await copyFile(join(root, 'src', name), join(destination, name));
}

const found = new Set();
const soundURLs = {};

for (const name of await readdir(join(root, 'src'))) {
  const match = /^(walk|fall|jump)(\.(mp3|wav|ogg|m4a))?$/i.exec(name);
  if (!match) continue;

  const file = join(root, 'src', name);
  const head = (await readFile(file)).subarray(0, 12);
  const wav =
    head.toString('ascii', 0, 4) === 'RIFF' &&
    head.toString('ascii', 8, 12) === 'WAVE';

  const target = wav
    ? match[1].toLowerCase() + '.wav'
    : name.toLowerCase();

  await copyFile(file, join(destination, target));
  found.add(match[1].toLowerCase());
  soundURLs[match[1].toLowerCase()] = '/src/' + target;
}

await writeFile(join(destination,'sounds.json'),JSON.stringify(soundURLs));

for (const name of ['walk', 'fall', 'jump']) {
  if (!found.has(name)) console.warn('Missing sound: src/' + name);
}

const images = join(root, 'img');

if ((await stat(images).catch(() => null))?.isDirectory()) {
  await cp(images, join(output, 'img'), {recursive: true});
}

const materials = join(root,'materials');

if ((await stat(materials).catch(() => null))?.isDirectory()) {
  await cp(materials,join(output,'materials'),{recursive:true});
}

await installSiteFooters(output);
await installSiteNavigation(output);


await installRadioAssets(output);

await buildPrivateEditor(output);

// Browser modules and physics are served locally for restricted/proxy browsers.
await mkdir(join(output,'vendor','three'),{recursive:true});
await cp(join(root,'node_modules','three','build'),join(output,'vendor','three','build'),{recursive:true});
await cp(join(root,'node_modules','three','examples','jsm'),join(output,'vendor','three','addons'),{recursive:true});
await mkdir(join(output,'vendor','rapier'),{recursive:true});
await copyFile(join(root,'node_modules','@dimforge','rapier3d-compat','rapier.mjs'),join(output,'vendor','rapier','rapier.mjs'));
async function localImports(directory){for(const entry of await readdir(directory,{withFileTypes:true})){const path=join(directory,entry.name);if(entry.isDirectory()){if(entry.name!=='vendor')await localImports(path);}else if(/\.(?:html|js)$/.test(entry.name)){const source=await readFile(path,'utf8');const updated=(/\.html$/i.test(entry.name)?source.replace('</head>',presentationAssets+'<link rel="preload" href="/font.ttf" as="font" type="font/ttf" crossorigin><link rel="stylesheet" href="/epikfont.css"><link rel="stylesheet" href="/responsive.css"></head>'):source).replaceAll('https://cdn.jsdelivr.net/npm/three@0.180.0/build/','/vendor/three/build/').replaceAll('https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/','/vendor/three/addons/').replaceAll('https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.19.0/+esm','/vendor/rapier/rapier.mjs').replace(/\/build\/(client|hub)\.js(?:\?v=[\w-]+)?(?=["'])/g,'/build/$1.js?v=build-53').replace(/\/(site|avatars|shared-header|avatar-preview|avatar-materials|avatar-surfaces|bustus-override|classic-water|classic-hud|classic-menu|software-avatar|preview-triangle|join-game|game)\.js(?:\?v=[\w-]+)?(?=["'])/g,'/$1.js?v=build-53');if(updated!==source)await writeFile(path,updated);}}}
await localImports(output);
