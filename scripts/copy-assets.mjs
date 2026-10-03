import {buildPrivateEditor} from './build-build.mjs';
import {cp, mkdir, readdir, copyFile, readFile, writeFile, stat, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {installSiteFooters} from './site-footer.mjs';
import {installRadioAssets} from './radio-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');

await rm(output, {recursive: true, force: true});
await cp(join(root, 'epikblox-blank/public'), output, {recursive: true});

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


await installRadioAssets(output);

await buildPrivateEditor(output);
