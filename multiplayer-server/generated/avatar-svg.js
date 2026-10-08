// src/avatar-svg.js
import * as T4 from "three";
import { GLTFLoader as GLTFLoader2 } from "three/addons/loaders/GLTFLoader.js";
import { clone as clone2 } from "three/addons/utils/SkeletonUtils.js";

// epikblox-blank/public/catalog-items.js
var CATALOG_ITEMS = Object.freeze([
  Object.freeze({ id: "2026-epikblox-visor", name: "2026 Visor", category: "accessories", slot: "hat", price: 0, model: "/assets/accessories/2026-epikblox-visor.glb", creator: Object.freeze({ name: "Bustus", id: 4 }) }),
  Object.freeze({ id: "cone", name: "Cone", category: "accessories", slot: "hat", price: 0, model: "/assets/accessories/cone.glb", fit: "cone", creator: Object.freeze({ name: "Bob", id: 15 }) }),
  Object.freeze({ id: "cheez-hat", name: "Cheez Hat", category: "accessories", slot: "hat", price: 0, model: "/assets/accessories/cheez-hat.glb", fit: "top", creator: Object.freeze({ name: "Bustus", id: 4 }) }),
  Object.freeze({ id: "teapot-hat", name: "Teapot Hat", category: "accessories", slot: "hat", price: 0, model: "/assets/accessories/teapot-hat.glb", fit: "teapot", creator: Object.freeze({ name: "Bustus", id: 4 }) })
]);

// epikblox-blank/public/accessory-fit.js
var ACCESSORY_ATTACHMENTS = Object.freeze(["head", "body", "leftarm", "rightarm", "leftleg", "rightleg"]);
var DEFAULT_FIT = Object.freeze({ position: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0]), scale: Object.freeze([1, 1, 1]) });
function cleanAccessoryFit(value) {
  if (value === void 0 || value === null) return { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  if (typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((k) => !["position", "rotation", "scale"].includes(k))) return null;
  const result = {};
  for (const key of ["position", "rotation", "scale"]) {
    const a = value[key] ?? DEFAULT_FIT[key], min = key === "scale" ? 0.1 : key === "rotation" ? -180 : -4, max = key === "scale" ? 4 : key === "rotation" ? 180 : 4;
    if (!Array.isArray(a) || a.length !== 3 || a.some((n2) => typeof n2 !== "number" || !Number.isFinite(n2) || n2 < min || n2 > max)) return null;
    result[key] = a.map((n2) => Math.round(n2 * 1e3) / 1e3);
  }
  return result;
}

// epikblox-blank/public/creations.js
var ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
var CREATION_ID_PATTERN = ID.source;
var CREATION_KINDS = Object.freeze(["accessory", "tshirt", "shirt", "pants"]);
var CLOTHING_KINDS = Object.freeze(["tshirt", "shirt", "pants"]);

// epikblox-blank/public/faces.js
var BUILT_IN_FACES = Object.freeze(["Smile", "Frown"]);
function isFaceId(value) {
  return typeof value === "string" && (BUILT_IN_FACES.includes(value) || value.length <= 32 && !["smile", "frown"].includes(value) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value));
}
var cleanFace = (value) => isFaceId(value) ? value : "Smile";

// epikblox-blank/public/accessory-anchors.js
import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
var anchors = /* @__PURE__ */ new WeakMap();
var bones = { head: "Neck", body: "TorsoJoint", leftarm: "LeftShoulder", rightarm: "RightShoulder", leftleg: "LeftHip", rightleg: "RightHip" };
function measureBodyPart(part, model) {
  model.updateWorldMatrix(true, false);
  model.updateMatrixWorld(true);
  if (part.isSkinnedMesh) part.skeleton.update();
  const matrix = new T.Matrix4().copy(model.matrixWorld).invert().multiply(part.matrixWorld), box = new T.Box3(), point = new T.Vector3();
  for (let i = 0; i < part.geometry.attributes.position.count; i++) box.expandByPoint(part.getVertexPosition(i, point).applyMatrix4(matrix));
  return box;
}
function accessoryAnchors(model, parts) {
  if (anchors.has(model)) return anchors.get(model);
  const result = {};
  for (const [name, boneName] of Object.entries(bones)) {
    const part = parts[name === "body" ? "torso" : name];
    if (!part) continue;
    const box = measureBodyPart(part, model), bone = model.getObjectByName(boneName) || part;
    result[name] = { box, bone, toBone: new T.Matrix4().copy(bone.matrixWorld).invert().multiply(model.matrixWorld) };
  }
  const full = new T.Box3();
  for (const a of Object.values(result)) full.union(a.box);
  result.units = full.getSize(new T.Vector3()).y / 6;
  anchors.set(model, result);
  return result;
}
function mountAccessory(object, anchor) {
  object.updateMatrix();
  object.applyMatrix4(anchor.toBone);
  anchor.bone.add(object);
  object.updateWorldMatrix(true, true);
  return object;
}
function prepareAccessoryModel(root) {
  const remove = [];
  root.traverse((part) => {
    if (part.isLight || part.isCamera) {
      remove.push(part);
      return;
    }
    if (!part.isMesh) return;
    part.castShadow = true;
    part.receiveShadow = true;
    if (!part.isSkinnedMesh) part.frustumCulled = true;
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (material?.isMeshStandardMaterial || material?.isMeshPhysicalMaterial) {
        if (!material.metalnessMap) material.metalness = Math.min(material.metalness, 0.1);
      }
    }
  });
  for (const object of remove) object.removeFromParent();
  return root;
}
function fitCreationAccessory(model, parts, source, info) {
  const cached = accessoryAnchors(model, parts), anchor = cached[info.attach] || cached.body;
  if (!anchor) return null;
  const fit = cleanAccessoryFit(info.fit);
  if (!fit) return null;
  const object = clone(source), pivot = new T.Group();
  pivot.add(object);
  object.updateWorldMatrix(true, true);
  object.traverse((p) => {
    if (p.isSkinnedMesh) p.skeleton.update();
  });
  const bounds = new T.Box3().setFromObject(object, true), size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3());
  if (bounds.isEmpty() || ![...size.toArray(), ...center.toArray()].every(Number.isFinite) || Math.max(...size.toArray()) < 1e-6) return null;
  const targetSize = anchor.box.getSize(new T.Vector3()), target = anchor.box.getCenter(new T.Vector3());
  const scale = info.attach === "head" ? targetSize.x * 1.1 / Math.max(size.x, size.z, size.y * 0.5) : targetSize.y * 1.1 / Math.max(size.x, size.y, size.z);
  object.position.sub(center);
  object.updateMatrix();
  pivot.scale.set(scale * fit.scale[0], scale * fit.scale[1], scale * fit.scale[2]);
  pivot.rotation.set(...fit.rotation.map(T.MathUtils.degToRad));
  if (info.attach === "head") target.y = anchor.box.max.y - targetSize.y * 0.2 + size.y * scale * fit.scale[1] / 2;
  pivot.position.copy(target).add(new T.Vector3().fromArray(fit.position).multiplyScalar(cached.units));
  pivot.userData.creationId = info.id || "draft";
  pivot.userData.avatarAccessory = true;
  object.traverse((p) => {
    p.name = "Accessory_" + pivot.uuid + "_" + p.name;
    p.userData.avatarAccessory = true;
  });
  return mountAccessory(pivot, anchor);
}

// epikblox-blank/public/accessories.js
import * as T2 from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
function fitBuiltinAccessory(model, parts, source, item) {
  const anchor = accessoryAnchors(model, parts).head, bounds = anchor.box;
  const center = bounds.getCenter(new T2.Vector3()), size = bounds.getSize(new T2.Vector3());
  const object = source.clone(true);
  object.userData.accessoryId = item.id;
  object.traverse((part) => {
    part.userData.avatarAccessory = true;
  });
  if (item.fit === "top") {
    object.scale.setScalar(size.x * 0.75);
    object.position.set(center.x, bounds.max.y, center.z);
  } else if (item.fit === "cone") {
    object.scale.setScalar(size.x * 1.5);
    object.position.set(center.x, bounds.max.y - size.y * 0.32, center.z);
  } else if (item.fit === "teapot") {
    object.scale.set(size.x * 0.65, size.y * 0.83, size.z * 0.65);
    object.position.set(center.x, center.y + size.y * 0.26, center.z);
  } else {
    object.scale.set(size.x * 1.12 / 1.28793, size.x * 1.12 / 1.28793, size.z * 1.07 / 1.0158).multiplyScalar(0.92);
    object.position.set(center.x, bounds.max.y - size.y * 0.27, center.z + 0.1781 * object.scale.z);
  }
  mountAccessory(object, anchor);
}

// epikblox-blank/public/clothing-guide-labels.js
var faces = [
  [231, 74, 128, 128],
  [427, 74, 128, 128],
  [165, 74, 64, 128],
  [361, 74, 64, 128],
  [231, 8, 128, 64],
  [231, 204, 128, 64],
  [217, 355, 64, 128],
  [85, 355, 64, 128],
  [151, 355, 64, 128],
  [19, 355, 64, 128],
  [217, 289, 64, 64],
  [217, 485, 64, 64],
  [308, 355, 64, 128],
  [440, 355, 64, 128],
  [506, 355, 64, 128],
  [374, 355, 64, 128],
  [308, 289, 64, 64],
  [308, 485, 64, 64]
];
var layouts = /* @__PURE__ */ new WeakMap();
var luma = (p, i) => (p[i] + p[i + 1] + p[i + 2]) / 3;
function layout(reference) {
  if (layouts.has(reference)) return layouts.get(reference);
  const groups = faces.map(([x, y, w, h]) => {
    const background = ((y + 3) * 585 + x + 3) * 4, level = luma(reference, background), ink = [];
    for (let yy = y + 2; yy < y + h - 2; yy++) for (let xx = x + 2; xx < x + w - 2; xx++) {
      const i = (yy * 585 + xx) * 4;
      if (reference[i + 3] > 220 && Math.abs(luma(reference, i) - level) > 45) ink.push(i);
    }
    const mask = new Set(ink);
    const letters = ink.map((i) => {
      const px = i / 4 % 585, py = Math.floor(i / 4 / 585), neighbors = [];
      for (let radius = 2; radius <= 7 && neighbors.length < 12; radius++) for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const nx = px + dx, ny = py + dy, j = (ny * 585 + nx) * 4;
        if (nx > x + 1 && nx < x + w - 2 && ny > y + 1 && ny < y + h - 2 && !mask.has(j) && !mask.has(j - 4) && !mask.has(j + 4) && !mask.has(j - 585 * 4) && !mask.has(j + 585 * 4)) neighbors.push(j);
      }
      return { i, neighbors, sign: Math.sign(luma(reference, i) - level) };
    });
    const xs = ink.map((i) => i / 4 % 585), ys = ink.map((i) => Math.floor(i / 4 / 585));
    return { x, y, w, h, level, background, letters, mask, bounds: ink.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null };
  });
  layouts.set(reference, groups);
  return groups;
}
function repairGuideLabels(pixels, reference) {
  if (pixels.length !== 585 * 559 * 4 || reference.length !== pixels.length) return 0;
  let repaired = 0;
  for (const group of layout(reference)) {
    const fills = [];
    let hits = 0, valid = 0, holes = 0, matchingHoles = 0;
    if (group.bounds) {
      const [x1, y1, x2, y2] = group.bounds;
      for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) {
        const i = (y * 585 + x) * 4;
        if (pixels[i + 3] < 100) {
          holes++;
          if (group.mask.has(i)) matchingHoles++;
        }
      }
    }
    for (const { i, neighbors, sign } of group.letters) {
      const visible = neighbors.filter((j) => pixels[j + 3] > 220);
      if (visible.length < 6) continue;
      const color = [0, 1, 2].map((c) => visible.reduce((sum, j) => sum + pixels[j + c], 0) / visible.length), level = (color[0] + color[1] + color[2]) / 3;
      valid++;
      if (pixels[i + 3] < 100 || sign * (luma(pixels, i) - level) > Math.max(3, level * 0.07)) hits++;
      fills.push({ i, color, damaged: pixels[i + 3] < 100 || sign * (luma(pixels, i) - level) > Math.max(8, level * 0.3) });
    }
    const partialLabel = matchingHoles >= 8 && matchingHoles >= holes * 0.9;
    if (valid < 12 || valid < group.letters.length * 0.7 || hits / valid < 0.65 && !partialLabel) continue;
    for (const { i, color, damaged } of fills) {
      if (partialLabel && !damaged) continue;
      pixels.set([...color, 255], i);
      repaired++;
    }
  }
  return repaired;
}
function hasTemplateBackground(pixels, reference) {
  for (const { x, y, w, h, background } of layout(reference)) {
    let matches = 0;
    for (let yy = y + 3; yy < y + h - 3; yy += 3) for (let xx = x + 3; xx < x + w - 3; xx += 3) {
      const i = (yy * 585 + xx) * 4;
      if (pixels[i + 3] > 0 && [0, 1, 2].every((c) => Math.abs(pixels[i + c] - reference[background + c]) <= 3)) matches++;
    }
    if (matches > 60) return true;
  }
  return false;
}

// epikblox-blank/public/clothing-template.js
var CLOTHING_TEMPLATES = ["/assets/clothing/shirt-template.png", "/assets/clothing/classic-shirt-template.png"];
function cleanTemplateClothing(pixels, reference) {
  if (hasTemplateBackground(pixels, reference)) return clearTemplatePixels(pixels, reference);
  return repairGuideLabels(pixels, reference);
}
function clearTemplatePixels(pixels, reference) {
  if (pixels.length !== reference.length) return 0;
  let matches = 0, removed = 0;
  const same = (i) => reference[i + 3] > 0 && pixels[i + 3] > 0 && Math.abs(pixels[i] - reference[i]) <= 3 && Math.abs(pixels[i + 1] - reference[i + 1]) <= 3 && Math.abs(pixels[i + 2] - reference[i + 2]) <= 3;
  for (let i = 0; i < pixels.length; i += 4) if (same(i)) matches++;
  if (matches < 32) return 0;
  for (let i = 0; i < pixels.length; i += 4) if (same(i)) {
    pixels[i + 3] = 0;
    removed++;
  }
  return removed;
}

// epikblox-blank/public/avatar-surfaces.js
import * as T3 from "three";

// epikblox-blank/public/surface-shader.js?v=5
var STUD_PROFILE = Object.freeze({ halfWidth: 0.28, cornerRadius: 0.065, outline: 0.018, bevel: 0.012, shadowLength: 0.11 });
var surfaceHeightGLSL = `
const float epikStudHalfWidth=${STUD_PROFILE.halfWidth};
const float epikStudCorner=${STUD_PROFILE.cornerRadius};
const float epikStudOutline=${STUD_PROFILE.outline};
const float epikStudBevel=${STUD_PROFILE.bevel};
const float epikStudShadowLength=${STUD_PROFILE.shadowLength};
float epikSurfaceFootprint(vec2 uv){
 // Measure the unwrapped coordinates: fract/edge derivatives alias at seams.
 vec2 span=abs(dFdx(uv))+abs(dFdy(uv));
 return max(span.x,span.y);
}
float epikSurfaceDetail(float footprint){
 return 1.0-smoothstep(.18,.65,footprint);
}
float epikSquareDistance(vec2 p,float size,float corner){
 vec2 q=abs(p)-vec2(size-corner);
 return length(max(q,0.0))+min(max(q.x,q.y),0.0)-corner;
}
float epikStudHeight(vec2 uv){
 float edge=epikSquareDistance(fract(uv)-.5,epikStudHalfWidth,epikStudCorner);
 return .5+.127*(1.0-smoothstep(-epikStudBevel,epikStudBevel,edge));
}
float epikInletHeight(vec2 uv){
 vec2 p=fract(uv)-.5;
 float outer=epikSquareDistance(p,epikStudHalfWidth,epikStudCorner);
 float inner=epikSquareDistance(p,.20,.04);
 return .5+.035*(1.0-smoothstep(-.012,.012,outer))-.15*(1.0-smoothstep(-.02,.02,inner));
}
vec3 epikSurfaceInk(vec3 color,sampler2D tex,vec2 uv,vec2 cellUv,bool stud,float detail){
 float tone=texture2D(tex,uv).r;
 // Smooth neutral background, colored plastic, and restrained bright edges.
 tone=.5+(tone-.5)*smoothstep(.035,.085,abs(tone-.5));
 float ink=clamp(1.0+(tone-.5)*3.0,.35,1.10);
 if(stud){
  vec2 p=abs(fract(cellUv)-.5);
  float letterArea=1.0-smoothstep(.17,.21,max(p.x,p.y));
  float letterEdge=1.0-smoothstep(.38,.47,tone);
  ink*=1.0-.12*letterArea*letterEdge;
 }
 return color*mix(1.0,ink,detail);
}
vec3 epikSquareInk(vec3 color,sampler2D tex,vec2 atlasUv,vec2 uv,bool stud,float baseShadow){
 vec2 p=fract(uv)-.5;
 float edge=epikSquareDistance(p,epikStudHalfWidth,epikStudCorner);
 float pixel=epikSurfaceFootprint(uv),detail=epikSurfaceDetail(pixel);
 float width=epikStudOutline;
 float aa=max(.002,.5*pixel);
 float outline=1.0-smoothstep(width-aa,width+aa,abs(edge));
 if(!stud){
  float inner=epikSquareDistance(p,.20,.04);
  outline=max(outline,1.0-smoothstep(width-aa,width+aa,abs(inner)));
 }
 return epikSurfaceInk(color,tex,atlasUv,uv,stud,detail)*(1.0-baseShadow)*mix(1.0,.65,outline*detail);
}
float epikStudShadow(vec2 uv,vec3 surfacePosition,vec3 lightDirection){
 vec2 dx=dFdx(uv),dy=dFdy(uv);vec3 sx=dFdx(surfacePosition),sy=dFdy(surfacePosition);
 float det=dx.x*dy.y-dx.y*dy.x;if(abs(det)<1e-10)return 0.0;
 vec3 tu=(sx*dy.y-sy*dx.y)/det,tv=(sy*dx.x-sx*dy.x)/det;
 vec3 n=normalize(cross(sx,sy))*(gl_FrontFacing?1.0:-1.0);
 vec2 l=vec2(dot(normalize(tu),lightDirection),dot(normalize(tv),lightDirection));
 float vertical=max(0.0,dot(n,lightDirection)),horizontal=length(l);
 if(horizontal<.001||vertical<.001)return 0.0;
 vec2 offset=-l/horizontal*min(epikStudShadowLength,.06*horizontal/max(.25,vertical));
 vec2 p=fract(uv)-.5;float t=clamp(dot(p,offset)/max(dot(offset,offset),1e-8),0.0,1.0);
 float shifted=epikSquareDistance(p-t*offset,epikStudHalfWidth,epikStudCorner);
 float pixel=epikSurfaceFootprint(uv);
 float edge=epikSquareDistance(p,epikStudHalfWidth,epikStudCorner),aa=max(.002,.5*pixel);
 return .18*(1.0-smoothstep(-aa,aa,shifted))*smoothstep(-aa,aa,edge)*min(1.0,vertical*2.0)*epikSurfaceDetail(pixel);
}
`;

// epikblox-blank/public/avatar-surfaces.js
var rect = (x, y, w, h) => new T3.Vector4(x, y, w, h);
var TORSO_RECTS = [rect(231, 74, 128, 128), rect(427, 74, 128, 128), rect(165, 74, 64, 128), rect(361, 74, 64, 128), rect(231, 8, 128, 64), rect(231, 204, 128, 64)];
var RIGHT_RECTS = [rect(217, 355, 64, 128), rect(85, 355, 64, 128), rect(151, 355, 64, 128), rect(19, 355, 64, 128), rect(217, 289, 64, 64), rect(217, 485, 64, 64)];
var LEFT_RECTS = [rect(308, 355, 64, 128), rect(440, 355, 64, 128), rect(506, 355, 64, 128), rect(374, 355, 64, 128), rect(308, 289, 64, 64), rect(308, 485, 64, 64)];
function prepareAvatarGeometry(part) {
  part.updateWorldMatrix(true, false);
  if (part.isSkinnedMesh) part.skeleton.update();
  const geometry = part.geometry.clone();
  const positions = geometry.attributes.position, normals = geometry.attributes.normal;
  const points = new Float32Array(positions.count * 3);
  const directions = new Float32Array(positions.count * 3);
  const bounds = new T3.Box3(), point = new T3.Vector3(), normal = new T3.Vector3();
  const normalMatrix = new T3.Matrix3().getNormalMatrix(part.matrixWorld);
  for (let i = 0; i < positions.count; i++) {
    part.getVertexPosition(i, point).applyMatrix4(part.matrixWorld);
    bounds.expandByPoint(point);
    point.toArray(points, i * 3);
    normal.fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix).toArray(directions, i * 3);
  }
  const size = bounds.getSize(new T3.Vector3()), center = bounds.getCenter(new T3.Vector3());
  for (let i = 0; i < positions.count; i++) {
    for (let axis = 0; axis < 3; axis++) points[i * 3 + axis] = (points[i * 3 + axis] - center.getComponent(axis)) / Math.max(size.getComponent(axis), 1e-4);
  }
  geometry.setAttribute("epikBodyPosition", new T3.BufferAttribute(points, 3));
  geometry.setAttribute("epikBodyNormal", new T3.BufferAttribute(directions, 3));
  return { geometry, size };
}

// src/clothing-png.js
var signature = [137, 80, 78, 71, 13, 10, 26, 10];
var join = (arrays) => {
  const out = new Uint8Array(arrays.reduce((s, a) => s + a.length, 0));
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
};
async function streamBytes(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), chunks = [];
  let length = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw Error("Image is too large.");
    }
    chunks.push(value);
  }
  return join(chunks);
}
async function decodePNG(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || !signature.every((n2, i) => bytes[i] === n2)) throw Error("Not a PNG");
  const w = v.getUint32(16), h = v.getUint32(20), depth = bytes[24], type = bytes[25], channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!w || !h || w > 1024 || h > 1024 || !channels || bytes[28] || !(depth === 8 || type === 3 && [1, 2, 4].includes(depth))) throw Error("Unsupported PNG layout");
  const chunks = [];
  let palette, alpha;
  for (let p = 8; p + 12 <= bytes.length; ) {
    const n2 = v.getUint32(p);
    if (n2 > bytes.length - p - 12) throw Error("Invalid PNG");
    const name = String.fromCharCode(...bytes.subarray(p + 4, p + 8)), data = bytes.subarray(p + 8, p + 8 + n2);
    if (name === "IDAT") chunks.push(data);
    if (name === "PLTE") palette = data;
    if (name === "tRNS") alpha = data;
    p += n2 + 12;
  }
  const stride = Math.ceil(w * channels * depth / 8), bpp = Math.max(1, Math.ceil(channels * depth / 8));
  const raw = await streamBytes(join(chunks), new DecompressionStream("deflate"), (stride + 1) * h);
  if (raw.length !== (stride + 1) * h) throw Error("Invalid PNG rows");
  const scan = new Uint8Array(stride * h), pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < stride; x++) {
    const filter = raw[y * (stride + 1)], a = x >= bpp ? scan[y * stride + x - bpp] : 0, b = y ? scan[(y - 1) * stride + x] : 0, c = y && x >= bpp ? scan[(y - 1) * stride + x - bpp] : 0;
    let prediction = 0;
    if (filter === 1) prediction = a;
    else if (filter === 2) prediction = b;
    else if (filter === 3) prediction = Math.floor((a + b) / 2);
    else if (filter === 4) {
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      prediction = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    } else if (filter !== 0) throw Error("Invalid PNG filter");
    scan[y * stride + x] = raw[y * (stride + 1) + x + 1] + prediction & 255;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dest = (y * w + x) * 4, src = y * stride + x * channels;
    let r, g, b, a = 255;
    if (type === 3) {
      const idx = scan[y * stride + Math.floor(x * depth / 8)] >> 8 - depth - x * depth % 8 & (1 << depth) - 1;
      if (!palette || idx * 3 + 2 >= palette.length) throw Error("Invalid palette");
      [r, g, b] = palette.subarray(idx * 3, idx * 3 + 3);
      a = alpha?.[idx] ?? 255;
    } else if (type === 0 || type === 4) {
      r = g = b = scan[src];
      if (type === 4) a = scan[src + 1];
      else if (alpha && r === alpha[1]) a = 0;
    } else {
      [r, g, b] = scan.subarray(src, src + 3);
      if (type === 6) a = scan[src + 3];
      else if (alpha && r === alpha[1] && g === alpha[3] && b === alpha[5]) a = 0;
    }
    pixels.set([r, g, b, a], dest);
  }
  return { width: w, height: h, pixels };
}
var table = Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = i & 1 ? 3988292384 ^ i >>> 1 : i >>> 1;
  return i >>> 0;
});
function chunk(type, data) {
  const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  let crc = 4294967295;
  for (const n2 of out.subarray(4, -4)) crc = table[(crc ^ n2) & 255] ^ crc >>> 8;
  v.setUint32(out.length - 4, (crc ^ 4294967295) >>> 0);
  return out;
}
async function encodePNG({ width, height, pixels }) {
  const header = new Uint8Array(13), v = new DataView(header.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  const rows = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const compressed = await streamBytes(rows, new CompressionStream("deflate"), rows.length + 1e4);
  return join([new Uint8Array(signature), chunk("IHDR", header), chunk("IDAT", compressed), chunk("IEND", new Uint8Array())]);
}
var references = /* @__PURE__ */ new WeakMap();
async function cleanClothingPNG(bytes, env) {
  if (bytes.length < 29 || new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(16) !== 585 || new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(20) !== 559) return bytes;
  try {
    if (!references.has(env.ASSETS)) references.set(env.ASSETS, Promise.all(CLOTHING_TEMPLATES.map((path) => env.ASSETS.fetch(new Request("https://assets.local" + path)).then(async (r) => {
      if (!r.ok) throw Error("Missing template");
      return decodePNG(new Uint8Array(await r.arrayBuffer()));
    }))).catch((error) => {
      references.delete(env.ASSETS);
      throw error;
    }));
    const [image, templates] = await Promise.all([decodePNG(bytes), references.get(env.ASSETS)]);
    let changed = 0;
    for (const reference of templates) changed += cleanTemplateClothing(image.pixels, reference.pixels);
    return changed ? encodePNG(image) : bytes;
  } catch {
    return bytes;
  }
}

// epikblox-blank/public/avatar-materials.js
var materialChoices = [
  { id: "normal", label: "Normal", repeat: 0.25, shininess: 9, specular: 0.4 },
  { id: "diamondplate", label: "Diamond Plate", color: "#929292", repeat: 0.25, shininess: 160, specular: 0.9 },
  { id: "wood", label: "Wood", color: "#b99264", repeat: 0.25, shininess: 32, specular: 0.25 },
  { id: "slate", label: "Slate", color: "#8b9299", repeat: 0.25, shininess: 20, specular: 0.14 },
  { id: "concrete", label: "Concrete", color: "#b8b8b0", repeat: 0.25, shininess: 22, specular: 0.07 },
  { id: "aluminum", label: "Aluminum", color: "#b9bdc2", repeat: 0.25, shininess: 240, specular: 0.94 },
  { id: "ice", label: "Ice", color: "#a4ccde", repeat: 0.25, shininess: 190, specular: 1 },
  { id: "grass", label: "Grass", color: "#60924a", repeat: 0.25, shininess: 18, specular: 0.17 },
  { id: "sand", label: "Sand", color: "#d7c59a", repeat: 0.125, shininess: 3, specular: 0.04 },
  { id: "water", label: "Water (2013)", color: "#167bac", repeat: 0.05, shininess: 160, specular: 0.85 }
];
var materialIds = materialChoices.map((material) => material.id);
function canChooseMaterial(username) {
  return typeof username === "string" && ["bustus", "classicisbetter", "kaynem12"].includes(username.trim().toLowerCase());
}
function materialFor(username, value) {
  if (!canChooseMaterial(username)) return "normal";
  return materialIds.includes(value) ? value : username.trim().toLowerCase() === "bustus" ? "diamondplate" : "normal";
}

// src/avatar-svg.js
var defaults = { head: "#f5cd30", torso: "#0d69ac", leftarm: "#f5cd30", rightarm: "#f5cd30", leftleg: "#4b974b", rightleg: "#4b974b" };
var torso = [[231, 74, 128, 128], [427, 74, 128, 128], [165, 74, 64, 128], [361, 74, 64, 128], [231, 8, 128, 64], [231, 204, 128, 64]];
var right = [[217, 355, 64, 128], [85, 355, 64, 128], [151, 355, 64, 128], [19, 355, 64, 128], [217, 289, 64, 64], [217, 485, 64, 64]];
var left = [[308, 355, 64, 128], [440, 355, 64, 128], [506, 355, 64, 128], [374, 355, 64, 128], [308, 289, 64, 64], [308, 485, 64, 64]];
var decode = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
var base64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
var dataURI = (bytes, type) => `data:${type};base64,${base64(bytes)}`;
var xml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
var assets = /* @__PURE__ */ new Map();
async function asset(env, path) {
  if (!assets.has(path)) assets.set(path, env.ASSETS.fetch(new Request("https://assets.local" + path)).then(async (r) => {
    if (!r.ok) throw Error("Avatar asset unavailable");
    return new Uint8Array(await r.arrayBuffer());
  }).catch((e) => {
    assets.delete(path);
    throw e;
  }));
  return assets.get(path);
}
async function loadAvatarGLB(bytes) {
  const loader = new GLTFLoader2();
  loader.register((parser) => ({ name: "EPIK_SERVER_TEXTURES", async loadTexture(index) {
    const definition = parser.json.textures[index], image = parser.json.images[definition.source];
    let uri = image.uri;
    if (!uri) {
      const buffer = await parser.getDependency("bufferView", image.bufferView);
      uri = dataURI(new Uint8Array(buffer), image.mimeType);
    }
    if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(uri || "")) throw Error("Accessory texture unavailable");
    const sampler = parser.json.samplers?.[definition.sampler] || {}, wrapping = { 33071: T4.ClampToEdgeWrapping, 33648: T4.MirroredRepeatWrapping, 10497: T4.RepeatWrapping }, filters = { 9728: T4.NearestFilter, 9729: T4.LinearFilter, 9984: T4.NearestMipmapNearestFilter, 9985: T4.LinearMipmapNearestFilter, 9986: T4.NearestMipmapLinearFilter, 9987: T4.LinearMipmapLinearFilter };
    const texture = new T4.Texture();
    texture.flipY = false;
    texture.wrapS = wrapping[sampler.wrapS] ?? T4.RepeatWrapping;
    texture.wrapT = wrapping[sampler.wrapT] ?? T4.RepeatWrapping;
    texture.magFilter = filters[sampler.magFilter] ?? T4.LinearFilter;
    texture.minFilter = filters[sampler.minFilter] ?? T4.LinearMipmapLinearFilter;
    texture.userData.svgURI = uri;
    return texture;
  } }));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
}
var avatarFile;
var builtinModels = /* @__PURE__ */ new Map();
async function baseAvatar(env) {
  return avatarFile ||= asset(env, "/src/Avatar-2008.glb").then(loadAvatarGLB).catch((e) => {
    avatarFile = null;
    throw e;
  });
}
async function builtinModel(env, item) {
  if (!builtinModels.has(item.id)) builtinModels.set(item.id, asset(env, item.model).then(loadAvatarGLB).catch((e) => {
    builtinModels.delete(item.id);
    throw e;
  }));
  return builtinModels.get(item.id);
}
var surfaceFace = (n2) => {
  const a = [Math.abs(n2.x), Math.abs(n2.y), Math.abs(n2.z)];
  return a[2] >= a[0] && a[2] >= a[1] ? n2.z < 0 ? 1 : 0 : a[0] >= a[1] ? n2.x < 0 ? 2 : 3 : n2.y > 0 ? 4 : 5;
};
var bodyUV = (p, f) => [f === 1 ? 0.5 - p.x : f === 2 ? p.z + 0.5 : f === 3 ? 0.5 - p.z : p.x + 0.5, f === 4 ? p.z + 0.5 : f === 5 ? 0.5 - p.z : 0.5 - p.y];
var n = (value) => Number(value.toFixed(6));
function textureClip(points, padding = 0.4) {
  const turn = (points[1].x - points[0].x) * (points[2].y - points[0].y) - (points[1].y - points[0].y) * (points[2].x - points[0].x), sign = Math.sign(turn);
  if (Math.abs(turn) < 1e-6) return points;
  return points.map((p, i) => {
    const before = points[(i + 2) % 3], after = points[(i + 1) % 3], a = new T4.Vector2(p.x - before.x, p.y - before.y).normalize(), b = new T4.Vector2(after.x - p.x, after.y - p.y).normalize(), normal = new T4.Vector2(a.y, -a.x).multiplyScalar(sign), sum = normal.clone().add(new T4.Vector2(b.y, -b.x).multiplyScalar(sign)), denominator = sum.dot(normal);
    const offset = denominator > 1e-6 ? sum.multiplyScalar(padding / denominator) : normal.multiplyScalar(padding);
    offset.clampLength(0, padding * 2);
    return { ...p, x: p.x + offset.x, y: p.y + offset.y };
  });
}
async function renderAvatarSVG(profile, items, env, { catalog = false } = {}) {
  const model = clone2((await baseAvatar(env)).scene), parts = {}, scene = new T4.Scene(), textures = /* @__PURE__ */ new Map(), defs = [];
  const texture = (markup, clamp = false) => {
    const key = (clamp ? "clamp:" : "") + markup;
    if (!textures.has(key)) {
      const id = "t" + textures.size;
      textures.set(key, id);
      if (!clamp) defs.push(`<svg id="${id}" width="1" height="1" viewBox="0 0 1 1" overflow="hidden">${markup}</svg>`);
      else {
        const panel = id + "-panel", pieces = [`<use href="#${panel}"/>`], edge = 0.01, sample = 1 / 256;
        for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
          if (!x && !y) continue;
          const left2 = x < 0 ? -edge : x > 0 ? 1 : 0, top = y < 0 ? -edge : y > 0 ? 1 : 0, w = x ? edge : 1, h = y ? edge : 1;
          pieces.push(`<svg x="${left2}" y="${top}" width="${w}" height="${h}" viewBox="${x > 0 ? 1 - sample : 0} ${y > 0 ? 1 - sample : 0} ${x ? sample : 1} ${y ? sample : 1}" preserveAspectRatio="none" overflow="hidden"><use href="#${panel}"/></svg>`);
        }
        defs.push(`<svg id="${panel}" width="1" height="1" viewBox="0 0 1 1" overflow="hidden">${markup}</svg><svg id="${id}" width="1" height="1" viewBox="0 0 1 1" overflow="visible">${pieces.join("")}</svg>`);
      }
    }
    return textures.get(key);
  };
  const selection = catalog ? "normal" : materialFor(profile.username, profile.material), material = materialChoices.find((m) => m.id === selection);
  let materialImage;
  if (selection !== "normal") {
    materialImage = dataURI(await asset(env, selection === "sand" ? "/assets/terrain/sandTop.png" : "/textures/2013/" + selection + "-diffuse.png"), "image/png");
    defs.push(`<image id="classic-material" href="${materialImage}" width="1" height="1" preserveAspectRatio="none"/>`);
  }
  model.traverse((part) => {
    if (part.isLight) part.visible = false;
    if (!part.isMesh) return;
    const name = part.name.toLowerCase().replace(/[^a-z]/g, "");
    if (!(name in defaults)) return;
    parts[name] = part;
    part.userData.body = name;
    part.material = new T4.MeshBasicMaterial({ color: catalog ? "#a3a3a3" : /^#[0-9a-f]{6}$/i.test(profile.bodyColors?.[name]) ? profile.bodyColors[name] : defaults[name] });
  });
  if (materialImage) for (const [name, part] of Object.entries(parts)) {
    const tint = part.material.color.getHexString(), rgb = [0, 2, 4].map((i) => parseInt(tint.slice(i, i + 2), 16) / 255);
    defs.push(`<filter id="classic-tint-${name}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer>${["R", "G", "B"].map((c, i) => `<feFunc${c} type="linear" slope="${rgb[i]}"/>`).join("")}</feComponentTransfer></filter>`);
  }
  const box = new T4.Box3().setFromObject(model), height = box.getSize(new T4.Vector3()).y;
  model.scale.multiplyScalar(6 / height);
  model.position.sub(box.setFromObject(model).getCenter(new T4.Vector3()));
  scene.add(model);
  scene.updateMatrixWorld(true);
  accessoryAnchors(model, parts);
  for (const part of Object.values(parts)) part.geometry = prepareAvatarGeometry(part).geometry;
  const equipped = new Set(profile.equippedItems || []), warnings = [];
  for (const item of CATALOG_ITEMS.filter((item2) => equipped.has(item2.id))) {
    try {
      fitBuiltinAccessory(model, parts, (await builtinModel(env, item)).scene, item);
    } catch {
      warnings.push(item.name);
    }
  }
  for (const item of items.filter((item2) => item2.kind === "accessory")) {
    try {
      const file = await loadAvatarGLB(decode(item.data));
      if (!fitCreationAccessory(model, parts, prepareAccessoryModel(file.scene), { ...item, id: item._id })) throw Error("Accessory geometry unavailable");
    } catch {
      warnings.push(item.name);
    }
  }
  if (catalog && warnings.length) throw Error("Catalog accessory could not fully load");
  const clothes = {};
  for (const item of items.filter((item2) => ["shirt", "pants", "tshirt"].includes(item2.kind))) {
    const uri = dataURI(await cleanClothingPNG(decode(item.data), env), "image/png"), id = "clothing-" + item.kind;
    clothes[item.kind] = "#" + id;
    defs.push(`<image id="${id}" href="${uri}" width="${item.kind === "tshirt" ? 1 : 585}" height="${item.kind === "tshirt" ? 1 : 559}" preserveAspectRatio="none"/>`);
  }
  let face;
  if (!catalog) {
    const id = cleanFace(profile.face);
    const custom = items.find((item) => item.kind === "face");
    if (custom) face = `data:${custom.type};base64,${custom.data}`;
    else face = dataURI(await asset(env, id === "Frown" ? "/src/Frown.webp" : "/src/Face.webp"), "image/webp");
  }
  function bodyTexture(part, f) {
    const name = part.userData.body, color = "#" + part.material.color.getHexString(), rect2 = (name === "torso" ? torso : name.startsWith("right") ? right : left)[f];
    let markup = `<rect width="1" height="1" fill="${color}"/>`;
    if (materialImage) {
      const width2 = (f < 2 || f > 3 ? name === "torso" ? 2 : name === "head" ? 2 : 1 : 1) * material.repeat, height2 = (f < 4 ? 2 : 1) * material.repeat;
      markup += `<svg width="1" height="1" viewBox="0 0 ${width2} ${height2}" preserveAspectRatio="none"><use href="#classic-material" filter="url(#classic-tint-${name})"/></svg>`;
    }
    const layer = (uri) => {
      if (uri) markup += `<svg width="1" height="1" viewBox="${[rect2[0] + 0.5, rect2[1] + 0.5, rect2[2] - 1, rect2[3] - 1].join(" ")}" preserveAspectRatio="none"><use href="${uri}"/></svg>`;
    };
    if (name === "torso" || name.endsWith("leg")) layer(clothes.pants);
    if (name === "torso" || name.endsWith("arm")) layer(clothes.shirt);
    if (f === 0 && name === "torso" && clothes.tshirt) markup += `<use href="${clothes.tshirt}"/>`;
    if (f === 0 && name === "head" && face) markup += `<image href="${face}" x=".275" y=".05" width=".45" height=".9" preserveAspectRatio="none"/>`;
    return texture(markup, true);
  }
  const camera = new T4.OrthographicCamera(-2.52, 2.52, 3.6, -3.6, 0.1, 100);
  camera.position.set(-6, 3.2, 15);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  if (catalog) {
    const focus = new T4.Box3();
    for (const name of catalog === "pants" ? ["torso", "leftleg", "rightleg"] : ["shirt", "tshirt"].includes(catalog) ? ["torso", "leftarm", "rightarm"] : ["head"]) focus.union(new T4.Box3().setFromObject(parts[name]));
    if (catalog === "accessory") model.traverse((part) => {
      if (part.userData.accessoryId || part.userData.creationId) focus.union(new T4.Box3().setFromObject(part));
    });
    const center = focus.getCenter(new T4.Vector3());
    camera.position.copy(center).add(new T4.Vector3(-6, 2.4, 12));
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    let half = 0;
    for (const x of [focus.min.x, focus.max.x]) for (const y of [focus.min.y, focus.max.y]) for (const z of [focus.min.z, focus.max.z]) {
      const p = new T4.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      half = Math.max(half, Math.abs(p.x), Math.abs(p.y));
    }
    camera.left = -half * 1.1;
    camera.right = half * 1.1;
    camera.top = half * 1.1;
    camera.bottom = -half * 1.1;
  }
  camera.updateProjectionMatrix();
  scene.updateMatrixWorld(true);
  const width = 280, heightPx = catalog ? 280 : 400, triangles = [];
  scene.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    if (mesh.isSkinnedMesh) mesh.skeleton.update();
    const geometry = mesh.geometry, index = geometry.index, count = index?.count || geometry.attributes.position.count, cache = /* @__PURE__ */ new Map();
    const vertex = (i) => {
      if (!cache.has(i)) {
        const p = mesh.getVertexPosition(i, new T4.Vector3()).applyMatrix4(mesh.matrixWorld).project(camera);
        cache.set(i, { x: (p.x + 1) * width / 2, y: (1 - p.y) * heightPx / 2, z: p.z });
      }
      return cache.get(i);
    };
    for (let k = 0; k < count; k += 3) {
      const ids = [0, 1, 2].map((j) => index ? index.getX(k + j) : k + j), p = ids.map(vertex), material2 = Array.isArray(mesh.material) ? mesh.material[geometry.groups.find((g) => k >= g.start && k < g.start + g.count)?.materialIndex || 0] : mesh.material;
      if (!material2 || material2.opacity === 0 || p.some((v) => !Number.isFinite(v.x) || v.z < -1 || v.z > 1)) continue;
      const cross = (p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x);
      if (Math.abs(cross) < 1e-3 || material2.side !== T4.DoubleSide && cross >= 0) continue;
      let tex, uv;
      const normal = geometry.attributes.epikBodyNormal, body = geometry.attributes.epikBodyPosition;
      if (mesh.userData.body && normal && body) {
        const f = surfaceFace(new T4.Vector3().fromBufferAttribute(normal, ids[0]));
        tex = bodyTexture(mesh, f);
        uv = ids.map((i) => bodyUV(new T4.Vector3().fromBufferAttribute(body, i), f));
      } else if (material2.map?.userData.svgURI && geometry.attributes[material2.map.channel ? "uv" + material2.map.channel : "uv"]) {
        material2.map.updateMatrix();
        tex = texture(`<image href="${material2.map.userData.svgURI}" width="1" height="1" preserveAspectRatio="none"${material2.map.magFilter === T4.NearestFilter ? ' style="image-rendering:pixelated"' : ""}/>`);
        uv = ids.map((i) => {
          const v = new T4.Vector2().fromBufferAttribute(geometry.attributes[material2.map.channel ? "uv" + material2.map.channel : "uv"], i);
          material2.map.transformUv(v);
          return [v.x, v.y];
        });
      }
      triangles.push({ mesh: mesh.uuid, p, z: p.reduce((s, v) => s + v.z, 0) / 3, tex, uv, color: "#" + (material2.color?.getHexString() || "aaaaaa"), opacity: material2.opacity ?? 1 });
    }
  });
  const groups = [], byTransform = /* @__PURE__ */ new Map();
  for (const triangle of triangles) {
    const { p, tex, uv, mesh, opacity } = triangle;
    if (!tex) {
      groups.push({ ...triangle, points: [p] });
      continue;
    }
    const [a, b, c] = uv, [v, w, u] = p, det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) < 1e-10) continue;
    const xx = w.x - v.x, xy = w.y - v.y, yx = u.x - v.x, yy = u.y - v.y, A = (xx * (c[1] - a[1]) - yx * (b[1] - a[1])) / det, B = (xy * (c[1] - a[1]) - yy * (b[1] - a[1])) / det, C = (yx * (b[0] - a[0]) - xx * (c[0] - a[0])) / det, D = (yy * (b[0] - a[0]) - xy * (c[0] - a[0])) / det;
    const transform = [A, B, C, D, v.x - A * a[0] - C * a[1], v.y - B * a[0] - D * a[1]], key = [mesh, tex, opacity, ...transform.map((x) => x.toFixed(3))].join("|");
    let group = byTransform.get(key);
    if (!group) {
      group = { ...triangle, transform, points: [] };
      byTransform.set(key, group);
      groups.push(group);
    }
    group.points.push(p);
    group.z = group.points.reduce((sum, t) => sum + t.reduce((s, q) => s + q.z, 0) / 3, 0) / group.points.length;
  }
  groups.sort((a, b) => b.z - a.z);
  const shapes = [];
  for (const [i, { points, tex, transform, color, opacity }] of groups.entries()) {
    let markup;
    if (tex) {
      const path = points.map((p) => "M" + textureClip(p).map((v) => `${n(v.x)},${n(v.y)}`).join("L") + "Z").join(" ");
      defs.push(`<clipPath id="c${i}"><path d="${path}" fill-rule="nonzero"/></clipPath>`);
      markup = `<g clip-path="url(#c${i})"><use href="#${tex}" transform="matrix(${transform.map(n).join(" ")})"/></g>`;
    } else markup = `<polygon points="${(opacity === 1 ? textureClip(points[0]) : points[0]).map((v) => `${n(v.x)},${n(v.y)}`).join(" ")}" fill="${color}"/>`;
    shapes.push(opacity === 1 ? markup : `<g opacity="${n(opacity)}">${markup}</g>`);
  }
  for (const part of Object.values(parts)) part.geometry.dispose();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${heightPx}" viewBox="0 0 ${width} ${heightPx}" shape-rendering="geometricPrecision" role="img"><title>${xml(profile.username || "Catalog avatar")}</title>${warnings.length ? `<desc>Some accessories could not load: ${xml(warnings.join(", "))}</desc>` : ""}<defs>${defs.join("")}</defs>${shapes.join("")}</svg>`;
}
export {
  loadAvatarGLB,
  renderAvatarSVG,
  textureClip
};
