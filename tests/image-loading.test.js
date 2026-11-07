import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import {decodePNG} from '../src/clothing-png.js';
import {renderAvatarSVG} from '../src/avatar-svg.js';
import {configureAvatarWebP} from '../src/avatar-pixels.js';
import {startImageRecovery} from '../epikblox-blank/public/image-recovery.js';
const file=name=>fs.readFileSync(new URL('./fixtures/images/'+name,import.meta.url));
test('real accessory 1-bit grayscale textures decode without rejecting the whole image',async()=>{
 const pixels=await decodePNG(file('grayscale-1bit.png'));assert.equal(pixels.width,256);assert.equal(pixels.height,256);assert.equal(pixels.pixels[3],255);assert.equal(pixels.pixels[0],pixels.pixels[1]);
});
test('16-bit grayscale PNG values retain their full range',async()=>{
 const image=await decodePNG(file('grayscale-16bit.png'));assert.deepEqual([...image.pixels],[0,0,0,255,128,128,128,255,255,255,255,255]);
});
test('previously failing Clockwork Headphones render in headshots and catalog thumbnails',async()=>{
 configureAvatarWebP(await WebAssembly.compile(fs.readFileSync(createRequire(import.meta.url).resolve('@jsquash/webp/codec/dec/webp_dec.wasm'))));
 const env={ASSETS:{fetch:async request=>new Response(file(new URL(request.url).pathname.split('/').pop()))}};
 const item={_id:'headphones',name:'Clockwork Headphones',kind:'accessory',attach:'head',fit:{position:[0,-.7,0],rotation:[0,0,0],scale:[1.1,1.1,1.1]},data:file('headphones.glb').toString('base64')};
 for(const options of [{headshot:true,raster:true},{catalog:'accessory',raster:true}]){const svg=await renderAvatarSVG({username:'Fixture',equippedItems:[item._id]},[item],env,options);assert.match(svg,/data:image\/png;base64,/);assert(!svg.includes('unavailable'));}
});
test('failed offscreen thumbnails retry only when visible and recover in place',async t=>{
 const dom=new JSDOM('<img id="preview" src="/api/avatar-image?item=test">',{url:'https://epik.test/new/catalog',pretendToBeVisual:true}),w=dom.window,img=w.document.getElementById('preview');let top=3000,requests=0,notify;
 img.getBoundingClientRect=()=>({top,bottom:top+100,left:0,right:100});w.IntersectionObserver=class{constructor(fn){notify=fn;}observe(){}unobserve(){}disconnect(){}};
 w.Image=class{set src(value){requests++;queueMicrotask(()=>this.onload?.());}};
 const recovery=startImageRecovery(w);t.after(()=>{recovery.dispose();w.close();});const settle=()=>new Promise(r=>setImmediate(r));
 img.src='data:image/svg+xml,'+encodeURIComponent('<svg>Avatar unavailable</svg>');await settle();assert.equal(requests,0);top=20;notify();await settle();assert.equal(requests,1);assert.match(img.src,/api\/avatar-image\?item=test&imageRetry=1/);assert.equal(w.document.getElementById('preview'),img);
});
