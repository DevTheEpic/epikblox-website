import {fileURLToPath} from 'node:url';
import {prepareSiteAssets} from './site-assets.mjs';
const {manifest,sources}=await prepareSiteAssets(fileURLToPath(new URL('../',import.meta.url)));
console.log(`Website assets ready: ${Object.keys(manifest).length} files, ${Object.keys(sources).length} updates.`);
