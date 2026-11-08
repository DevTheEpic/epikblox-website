import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';

const [folder] = process.argv.slice(2);
const before = join(folder, 'native-game-from-website.png');
const after = join(folder, 'native-game-after-walk.png');
async function worldImage(file) {
    const {width, height} = await sharp(file).metadata();
    // Center-lower world region, away from chat, player list, top bar and hotbar.
    const crop = {
        left: Math.floor(width * 0.24),
        top: Math.floor(height * 0.45),
        width: Math.floor(width * 0.5),
        height: Math.floor(height * 0.35),
    };
    return sharp(file).extract(crop).resize(160, 96).removeAlpha().toColourspace('srgb').raw().toBuffer();
}
const [a,b] = await Promise.all([worldImage(before),worldImage(after)]);
assert.equal(a.length, b.length);
let changed = 0;
for (let p = 0; p < a.length; p += 3) {
    if (Math.abs(a[p]-b[p])+Math.abs(a[p+1]-b[p+1])+Math.abs(a[p+2]-b[p+2]) > 30) changed++;
}
const changedFraction = changed / (a.length/3);
const diag = join(folder, 'account-data', 'Diagnostics');
const files = (await readdir(diag)).filter(name => /^Player-\d+\.log$/.test(name));
let gameplay;
for (const file of files) {
    const rows = (await readFile(join(diag,file),'utf8')).trim().split(/\r?\n/).map(x=>JSON.parse(x));
    if (!rows.some(row=>row.tag==='avatar_gpu_ready') || !rows.some(row=>row.scene==='player')) continue;
    const gpu = rows.find(row=>row.kind==='gpu');
    gameplay = {
        renderer: gpu?.renderer,
        assetsReady: new Set(rows.filter(row=>row.tag==='avatar_gpu_ready').map(row=>row.key)).size,
        movingTicks: Math.max(0,...rows.map(row=>row.moving_ticks||0)),
    };
    break;
}
const result = {gameplay,changedFraction,source:'engine screen readback'};
await writeFile(join(folder,'website-gameplay-check.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
assert.match(gameplay?.renderer||'',/D3D12/i,'Unexpected renderer');
assert(gameplay.assetsReady>0 && gameplay.movingTicks>0,'Gameplay activity missing');
assert(changedFraction>.008,'Gameplay image did not change after confirmed walking');
