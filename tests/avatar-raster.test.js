import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {renderAvatarSVG} from '../src/avatar-svg.js';
import {encodePNG} from '../src/clothing-png.js';

// Exercise a second SVG image implementation, not source markup assertions.
// The production image also runs in browser <img>; this is not device profiling.
function pixels(svg,height=280){
 const result=spawnSync('python3',['-c',`
import ctypes,json,sys
from ctypes import c_void_p,c_char_p,c_int,c_size_t,c_ubyte,POINTER
try:
 r=ctypes.CDLL('librsvg-2.so.2');c=ctypes.CDLL('libcairo.so.2')
except OSError: sys.exit(77)
r.rsvg_handle_new_from_data.argtypes=[c_char_p,c_size_t,POINTER(c_void_p)];r.rsvg_handle_new_from_data.restype=c_void_p
c.cairo_image_surface_create.argtypes=[c_int,c_int,c_int];c.cairo_image_surface_create.restype=c_void_p
c.cairo_create.argtypes=[c_void_p];c.cairo_create.restype=c_void_p
r.rsvg_handle_render_cairo.argtypes=[c_void_p,c_void_p];r.rsvg_handle_render_cairo.restype=c_int
c.cairo_surface_flush.argtypes=[c_void_p]
c.cairo_image_surface_get_stride.argtypes=[c_void_p];c.cairo_image_surface_get_stride.restype=c_int
c.cairo_image_surface_get_data.argtypes=[c_void_p];c.cairo_image_surface_get_data.restype=POINTER(c_ubyte)
svg=sys.stdin.buffer.read();handle=r.rsvg_handle_new_from_data(svg,len(svg),None)
surface=c.cairo_image_surface_create(0,280,${height});assert r.rsvg_handle_render_cairo(handle,c.cairo_create(surface))
c.cairo_surface_flush(surface);raw=c.cairo_image_surface_get_data(surface);stride=c.cairo_image_surface_get_stride(surface)
counts=dict(visible=0,red=0,blue=0,yellow=0,gray=0)
for y in range(${height}):
 for x in range(280):
  i=y*stride+x*4;b,g,r,a=raw[i:i+4]
  if a<200:continue
  counts['visible']+=1
  if r>200 and g<100 and b<100:counts['red']+=1
  if b>100 and r<70 and b>r*2:counts['blue']+=1
  if r>200 and g>150 and b<100:counts['yellow']+=1
  if 140<r<180 and abs(g-r)<3 and abs(b-r)<3:counts['gray']+=1
print(json.dumps(counts))
`],{input:svg,encoding:'utf8'});
 if(result.status===77||result.error?.code==='ENOENT')return null;
 assert.equal(result.status,0,result.stderr||result.error?.message);return JSON.parse(result.stdout);
}
const env={ASSETS:{fetch:async request=>{
 const path=new URL(request.url).pathname;
 return new Response(await readFile(new URL(path.startsWith('/src/')?'..'+path:'../epikblox-blank/public'+path,import.meta.url)));
}}};
test('a real textured visor retains its red bitmap instead of a white texture panel',async t=>{
 const svg=await renderAvatarSVG({equippedItems:['2026-epikblox-visor']},[],env,{catalog:'accessory'}),counts=pixels(svg);
 if(!counts){t.skip('librsvg/Cairo rasterizer not installed');return;}
 assert.ok(counts.red>2000,JSON.stringify(counts));assert.ok(counts.gray>5000,JSON.stringify(counts));
});
test('a complete profile portrait remains visible with its face and skin colors',async t=>{
 const svg=await renderAvatarSVG({username:'Fixture'},[],env),counts=pixels(svg,400);
 if(!counts){t.skip('librsvg/Cairo rasterizer not installed');return;}
 assert.ok(counts.visible>20000,JSON.stringify(counts));assert.ok(counts.yellow>5000,JSON.stringify(counts));assert.ok(counts.blue>1000,JSON.stringify(counts));
});
test('clothing atlas crops render colored artwork and retain transparent skin areas',async t=>{
 const rgba=new Uint8ClampedArray(585*559*4);
 for(let y=74;y<202;y++)for(let x=231;x<359;x++)rgba.set([255,0,0,255],(y*585+x)*4);
 const data=Buffer.from(await encodePNG({width:585,height:559,pixels:rgba})).toString('base64');
 const svg=await renderAvatarSVG({},[{kind:'shirt',data}],env,{catalog:'shirt'}),counts=pixels(svg);
 if(!counts){t.skip('librsvg/Cairo rasterizer not installed');return;}
 assert.ok(counts.red>1000,JSON.stringify(counts));assert.ok(counts.gray>5000,JSON.stringify(counts));
});
