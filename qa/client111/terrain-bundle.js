// qa/client111/terrain-entry.js
import * as T5 from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// client/terrain111.js
import * as T4 from "three";

// epikblox-blank/public/terrain105-shape.js
var TERRAIN105 = Object.freeze({ revision: 105, tile: 512, border: 85, stride: 682, width: 2046, height: 1364 });
var BASIS_U105 = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0.7, 0, -0.7], [-0.7, 0, -0.7], [0.7, 0, 0.7], [-0.7, 0, 0.7], [1, 0, 0], [0.7, -0.7, 0], [0.7, 0.7, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0], [-0.7, -0.7, 0], [-0.7, 0.7, 0], [-1, 0, 0], [-1, 0, 0]];
var BASIS_V105 = [[0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, 0, 1], [0, 0, 1], [0, 0, 1], [0, -0.7, 0.7], [0, 0.7, 0.7], [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, -0.7, -0.7], [0, 0.7, -0.7]];
var dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var unit = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map((x) => x / length);
};
var segment4 = ([x, , z]) => Math.abs(x) > Math.abs(z) ? Number(x < 0) : 2 + Number(z < 0);
function projection105(n) {
  if (n[1] > 0.9) return 8;
  if (n[1] > 0.4) return 9 + segment4(n);
  if (n[1] < -0.8) return 13;
  if (n[1] < -0.6) return 14 + segment4(n);
  const [x, , z] = n, ax = Math.abs(x), az = Math.abs(z);
  return ax > az * 2 ? Number(x < 0) : az > ax * 2 ? 2 + Number(z < 0) : 4 + 2 * Number(x < 0) + Number(z < 0);
}
function layer105(kind, segment) {
  if (kind === "grass") return segment >= 13 ? { tile: 2, scale: 0.45 / 4 } : segment >= 8 ? { tile: 0, scale: 0.25 / 4 } : { tile: 1, scale: 0.2 / 4 };
  if (kind === "sand") return { tile: segment >= 8 ? 3 : 4, scale: 0.25 / 4 };
  return { tile: 5, scale: 0.55 / 4 };
}
function uv105(point, kind, normal) {
  const segment = projection105(normal), { tile, scale } = layer105(kind, segment);
  return [
    dot(point, BASIS_U105[segment]) * scale,
    dot(point, BASIS_V105[segment]) * scale,
    (tile % 3 * 682 + 85) / 2046,
    (Math.floor(tile / 3) * 682 + 85) / 1364
  ];
}
function buildTerrain105(t2) {
  const n = t2.columns + 1, count = n * (t2.rows + 1), positions = Array.from({ length: count }, (_, i) => [t2.origin[0] + i % n * t2.cell, t2.heights[i], t2.origin[1] + Math.floor(i / n) * t2.cell]);
  const soft = Array.from({ length: count }, () => [0, 0, 0]), kinds = [], faces = [];
  const add = (ids, side = false) => {
    const [a, b, c] = ids.map((i) => positions[i]), u = b.map((v2, k) => v2 - a[k]), v = c.map((v2, k) => v2 - a[k]), normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (!side) for (const id of ids) for (let k = 0; k < 3; k++) soft[id][k] += normal[k];
    faces.push({ ids, normal: unit(normal), side });
  };
  for (let j = 0; j < t2.rows; j++) for (let i = 0; i < t2.columns; i++) {
    const a = j * n + i;
    add([a, a + n, a + 1]);
    add([a + 1, a + n, a + n + 1]);
  }
  for (let j = 0; j <= t2.rows; j++) for (let i = 0; i <= t2.columns; i++) {
    const votes = /* @__PURE__ */ new Map();
    for (const [x, z] of [[i, j], [i - 1, j], [i, j - 1], [i - 1, j - 1]]) if (x >= 0 && x < t2.columns && z >= 0 && z < t2.rows) {
      const k = t2.materials[z * t2.columns + x] || "grass";
      votes.set(k, (votes.get(k) || 0) + 1);
    }
    kinds.push([...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || "grass");
    soft[j * n + i] = unit(soft[j * n + i]);
  }
  const wall = (a, b) => {
    const c = positions.length;
    positions.push([positions[a][0], t2.bottom, positions[a][2]], [positions[b][0], t2.bottom, positions[b][2]]);
    kinds.push(kinds[a], kinds[b]);
    add([a, b, c], true);
    add([b, c + 1, c], true);
  };
  for (let i = 0; i < t2.columns; i++) {
    wall(i, i + 1);
    wall(t2.rows * n + i + 1, t2.rows * n + i);
  }
  for (let j = 0; j < t2.rows; j++) {
    wall((j + 1) * n, j * n);
    wall(j * n + t2.columns, (j + 1) * n + t2.columns);
  }
  const result = { position: [], normal: [], terrainUv0: [], terrainUv1: [], terrainUv2: [], terrainWeights: [], terrainTop: [] };
  for (const { ids, normal: hard, side } of faces) {
    const normals = ids.map((id) => side ? hard : kinds[id] === "rock" ? hard : soft[id]);
    const projections = ids.map((id, k) => side ? hard : kinds[id] === "rock" && dot(hard, soft[id]) <= 0.75 ? hard : soft[id]);
    const top = projections.map((p) => Number(projection105(p) >= 8));
    for (let v = 0; v < 3; v++) {
      const point = positions[ids[v]];
      result.position.push(...point);
      result.normal.push(...normals[v]);
      result.terrainWeights.push(...[0, 1, 2].map((k) => Number(k === v)));
      result.terrainTop.push(...top);
      for (let k = 0; k < 3; k++) result["terrainUv" + k].push(...uv105(point, kinds[ids[k]], projections[k]));
    }
  }
  return result;
}

// epikblox-blank/public/terrain-shape.js
function terrainHeightAt(t2, x, z) {
  if (!t2) return null;
  const u = (x - t2.origin[0]) / t2.cell, v = (z - t2.origin[1]) / t2.cell;
  if (u < 0 || v < 0 || u > t2.columns || v > t2.rows) return null;
  const i = Math.min(t2.columns - 1, Math.floor(u)), j = Math.min(t2.rows - 1, Math.floor(v));
  const a = u - i, b = v - j, n = t2.columns + 1, k = j * n + i;
  const h00 = t2.heights[k], h10 = t2.heights[k + 1], h01 = t2.heights[k + n], h11 = t2.heights[k + n + 1];
  return a + b <= 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
}
function waterDepthAt(t2, x, z) {
  const h = terrainHeightAt(t2, x, z);
  return h === null || !Number.isFinite(t2.waterLevel) ? 0 : Math.max(0, t2.waterLevel - h);
}
function* iterateWaterTriangles(t2) {
  if (!Number.isFinite(t2.waterLevel)) return;
  const level = t2.waterLevel, n = t2.columns + 1;
  const point = (i, j) => [t2.origin[0] + i * t2.cell, t2.heights[j * n + i], t2.origin[1] + j * t2.cell];
  const wet = (i, j) => t2.heights[j * n + i] < level && t2.heights[j * n + i + 1] < level && t2.heights[(j + 1) * n + i] < level && t2.heights[(j + 1) * n + i + 1] < level;
  function* clip(points) {
    if (points.every((p) => p[1] >= level)) return;
    const polygon = [];
    for (let i = 0; i < 3; i++) {
      const a = points[i], b = points[(i + 1) % 3], inside = a[1] < level, next = b[1] < level;
      if (inside) polygon.push([a[0], level + 0.025, a[2]]);
      if (inside !== next) {
        const f = (level - a[1]) / (b[1] - a[1]);
        polygon.push([a[0] + (b[0] - a[0]) * f, level + 0.025, a[2] + (b[2] - a[2]) * f]);
      }
    }
    for (let i = 1; i + 1 < polygon.length; i++) yield [polygon[0], polygon[i], polygon[i + 1]];
  }
  for (let j = 0; j < t2.rows; j++) for (let i = 0; i < t2.columns; i++) {
    if (t2.heightfield && wet(i, j)) {
      let end = i + 1;
      while (end < t2.columns && end % 4 !== 0 && wet(end, j)) end++;
      const a = point(i, j), b = point(end, j), c = point(i, j + 1), d = point(end, j + 1);
      for (const p of [a, b, c, d]) p[1] = level + 0.025;
      yield [a, c, b];
      yield [b, c, d];
      i = end - 1;
    } else {
      const a = point(i, j), b = point(i + 1, j), c = point(i, j + 1), d = point(i + 1, j + 1);
      yield* clip([a, c, b]);
      yield* clip([b, c, d]);
    }
  }
}

// epikblox-blank/public/terrain106.js
import * as T2 from "three";

// epikblox-blank/public/terrain105.js
import * as T from "three";

// epikblox-blank/public/graphics91.js
var GRAPHICS_TIERS = Object.freeze([
  [16, 512, 10, 0, 0, 0.85],
  [20, 512, 12, 0, 0, 0.9],
  [24, 512, 15, 0, 0, 0.95],
  [28, 1024, 15, 0, 0, 1],
  [32, 1024, 20, 6, 256, 1],
  [48, 2048, 24, 10, 384, 1],
  [72, 2048, 30, 15, 512, 1],
  [112, 4096, 30, 20, 768, 1],
  [176, 4096, 45, 30, 1024, 1],
  [256, 4096, 60, 60, 1536, 1]
].map((v, i) => Object.freeze({ level: i + 1, shadowHalf: v[0], shadowSize: v[1], shadowFPS: v[2], reflectionFPS: v[3], reflectionSize: v[4], scale: v[5], studRelief: i >= 3, reflections: i >= 4, advancedLighting: i >= 7, sunRays: i >= 8, raySamples: i === 9 ? 48 : 24 })));

// epikblox-blank/public/terrain-water106-config.js
var WATER106 = Object.freeze({ height: 0.6, speed: 12, transparency: 0.42, color: 2326446, shoreFade: 3, hysteresis: 0.08 });
var waveFrequency106 = 2 * Math.PI / (85 * Math.sqrt(WATER106.height));
var smooth = (x) => {
  x = Math.max(0, Math.min(1, x));
  return x * x * (3 - 2 * x);
};
function waterDisplacement106(x, z, time, depth) {
  const f = waveFrequency106, phase = time * WATER106.speed * f;
  return (Math.sin((z - x) * f - phase) + Math.sin((z + x) * f + phase)) * WATER106.height * smooth(depth / WATER106.shoreFade);
}
function isUnderwater106(p, t2, time, depth, previous = false) {
  if (depth <= 0) return false;
  const surface = t2.waterLevel + 0.025 + waterDisplacement106(p.x, p.z, time, depth);
  return p.y < surface + (previous ? WATER106.hysteresis : -WATER106.hysteresis);
}

// epikblox-blank/public/terrain106.js
function installWater106(water, terrain, scene2, skyScene, depthAt) {
  const material = water.material, u = material.uniforms;
  const replace = (source, from, to) => {
    if (source.split(from).length !== 2) throw Error("Water106 shader boundary changed");
    return source.replace(from, to);
  };
  const declarations = "uniform float waveFrequency106;uniform float waveHeight106;uniform float waveSpeed106;uniform float underwater106;\n";
  material.vertexShader = declarations + replace(
    material.vertexShader,
    "p.z+=(sin(p.x*.09+time*1.5)+sin(-p.y*.13+p.x*.025-time*1.1))*.16*shore;",
    "float phase=time*waveSpeed106*waveFrequency106; p.z+=(sin((-p.y-p.x)*waveFrequency106-phase)+sin((-p.y+p.x)*waveFrequency106+phase))*waveHeight106*shore;"
  );
  material.fragmentShader = declarations + replace(
    material.fragmentShader,
    "float a=cos(waterWorld.x*.09+time*1.5),b=cos(waterWorld.z*.13+waterWorld.x*.025-time*1.1);",
    "float phase=time*waveSpeed106*waveFrequency106;float a=cos((waterWorld.z-waterWorld.x)*waveFrequency106-phase),b=cos((waterWorld.z+waterWorld.x)*waveFrequency106+phase);"
  );
  material.fragmentShader = replace(
    material.fragmentShader,
    "vec2(a*.0144+b*.004,b*.0208)+rippleNormal.xy*.3",
    "vec2(-a+b,a+b)*waveFrequency106*waveHeight106+rippleNormal.xy*.25"
  );
  material.fragmentShader = replace(
    material.fragmentShader,
    "gl_FragColor=vec4(result,mix(opacity,1.0,fresnel));",
    "gl_FragColor=vec4(mix(result,color*.75,underwater106*.55),mix(mix(opacity,1.0,fresnel),1.0,underwater106));"
  );
  Object.assign(u, { waveFrequency106: { value: waveFrequency106 }, waveHeight106: { value: WATER106.height }, waveSpeed106: { value: WATER106.speed }, underwater106: { value: 0 } });
  u.color.value.setHex(WATER106.color);
  material.name = "Revival waves and water 106";
  material.needsUpdate = true;
  water.geometry.computeBoundingSphere();
  water.geometry.boundingSphere.radius += WATER106.height * 2;
  const color = new T2.Color(WATER106.color), density = 1 - WATER106.transparency, far = 10 + 190 * WATER106.transparency;
  const fog = new T2.Fog(color, -far * density / (1 - density), far);
  let underwater = false, previousBackground = null, previousSkyVisible = true, previousFog = scene2.fog;
  function restore() {
    scene2.fog = scene2.userData.ambienceFog || previousFog;
    scene2.background = previousBackground;
    if (skyScene) skyScene.visible = previousSkyVisible;
  }
  return { update(camera2) {
    const next = isUnderwater106(camera2.position, terrain, u.time.value, depthAt(terrain, camera2.position.x, camera2.position.z), underwater);
    if (next && !underwater) {
      previousBackground = scene2.background;
      previousSkyVisible = skyScene?.visible ?? true;
    }
    if (!next && underwater) restore();
    underwater = next;
    u.underwater106.value = Number(next);
    scene2.userData.underwater106 = next;
    if (next) {
      scene2.fog = fog;
      scene2.background = color;
      if (skyScene) skyScene.visible = false;
    } else scene2.fog = scene2.userData.ambienceFog || previousFog;
  }, dispose() {
    if (underwater) restore();
    delete scene2.userData.underwater106;
  } };
}

// client/terrain-water111.js
import * as T3 from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
var waterNormalGLSL = `uniform float epikWaterReady;vec3 epikWaterNormal(vec2 uv){return normalize(vec3(sin(uv.x*7.0+uv.y*2.0)*.08,cos(uv.y*8.0-uv.x)*.08,1.0));}`;
var waterUniforms = () => ({ epikWaterReady: { value: 1 } });
function createTerrainWater(terrain, { getSky = () => null, skyScene = null, sunDirection = new T3.Vector3(0.4, 0.8, 0.3), reflectionFPS = 20 } = {}) {
  const clock = { value: 0 };
  const positions = [], depths = [];
  for (const tri of iterateWaterTriangles(terrain)) for (const p of tri) {
    positions.push(p[0], -p[2], 0);
    depths.push(waterDepthAt(terrain, p[0], p[2]));
  }
  const geometry = new T3.BufferGeometry();
  geometry.setAttribute("position", new T3.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("waterDepth", new T3.Float32BufferAttribute(depths, 1));
  geometry.computeBoundingSphere();
  const water = new Reflector(geometry, { textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 3e-3, color: 1473452, shader: {
    name: "EpikBlox supplied water 111",
    uniforms: { ...waterUniforms(clock), suppliedWater111: { value: null }, suppliedWaterReady111: { value: 0 }, color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: clock, lightDirection: { value: sunDirection.clone() }, reflected: { value: 0 } },
    vertexShader: `uniform mat4 textureMatrix;uniform float time;attribute float waterDepth;varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
   #include <common>
   #include <logdepthbuf_pars_vertex>
   void main(){vec3 p=position;depth=waterDepth;float shore=smoothstep(0.0,3.0,depth);
    p.z+=(sin(p.x*.09+time*1.5)+sin(-p.y*.13+p.x*.025-time*1.1))*.16*shore;
    reflectionUV=textureMatrix*vec4(p,1.0);waterWorld=(modelMatrix*vec4(p,1.0)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
    #include <logdepthbuf_vertex>
   }`,
    fragmentShader: waterNormalGLSL + `uniform vec3 color;uniform sampler2D suppliedWater111;uniform float suppliedWaterReady111;uniform sampler2D tDiffuse;uniform float time;uniform vec3 lightDirection;uniform float reflected;varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
   #include <common>
   #include <logdepthbuf_pars_fragment>
   void main(){
    #include <logdepthbuf_fragment>
    float a=cos(waterWorld.x*.09+time*1.5),b=cos(waterWorld.z*.13+waterWorld.x*.025-time*1.1);
    vec3 rippleNormal=mix(vec3(0.0,0.0,1.0),epikWaterNormal(waterWorld.xz*.05),epikWaterReady);
    float wave=smoothstep(0.0,3.0,depth);vec2 gradient=(vec2(a*.0144+b*.004,b*.0208)+rippleNormal.xy*.3)*wave;
    vec3 normal=normalize(vec3(-gradient.x,1.0,-gradient.y));if(!gl_FrontFacing)normal=-normal;
    vec3 view=normalize(cameraPosition-waterWorld);
    float fresnel=.0204+.9796*pow(1.0-clamp(dot(normal,view),0.0,1.0),5.0);float shore=1.0-smoothstep(0.0,14.0,depth);
    vec4 uv=reflectionUV;uv.xy+=gradient*.025*uv.w;vec3 mirror=texture2DProj(tDiffuse,uv).rgb;
    float daylight=.18+.82*smoothstep(-.05,.3,lightDirection.y);
    vec3 base=mix(color*.58,color,exp(-depth*.07))*daylight*(.97+rippleNormal.y*.045);float strength=fresnel*(.9+.1*shore)*reflected;
    vec3 supplied=texture2D(suppliedWater111,waterWorld.xz/16.0+vec2(time*.003,time*.002)).rgb;
    base=mix(base,supplied*daylight*mix(.65,1.0,exp(-depth*.07)),suppliedWaterReady111*.85);
    vec3 result=mix(base,mirror,clamp(strength,0.0,.72));
    float glint=pow(max(0.0,dot(reflect(-normalize(lightDirection),normal),view)),160.0);result+=vec3(.9,.95,1.0)*glint*.1*daylight;
    float opacity=mix(.62,.92,1.0-exp(-depth*.16));gl_FragColor=vec4(result,mix(opacity,1.0,fresnel));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
  } });
  water.name = "Water";
  water.rotation.x = -Math.PI / 2;
  water.position.y = terrain.waterLevel + 0.025;
  water.renderOrder = 2;
  water.material.transparent = true;
  water.material.depthWrite = false;
  water.material.side = T3.DoubleSide;
  Object.assign(water.material.uniforms, waterUniforms(water.material.uniforms.time));
  const uniforms = water.material.uniforms, capture = water.onBeforeRender;
  const drawingSize = new T3.Vector2(), lastPosition = new T3.Vector3(Infinity, Infinity, Infinity), lastRotation = new T3.Quaternion();
  let last = -Infinity, disposed = false, reflectionFailed = false;
  water.onBeforeRender = function(renderer2, scene2, camera2) {
    if (disposed || reflectionFailed) return;
    if (camera2.position.y < water.position.y || camera2.position.y - terrain.waterLevel > 400) {
      uniforms.reflected.value = 0;
      return;
    }
    if (reflectionFPS > 0 && uniforms.time.value - last < 1 / reflectionFPS) return;
    const moved = camera2.position.distanceToSquared(lastPosition) > 0.25 || camera2.quaternion.angleTo(lastRotation) > 0.025;
    if (!moved && uniforms.time.value - last < 1 / 15) return;
    lastPosition.copy(camera2.position);
    lastRotation.copy(camera2.quaternion);
    renderer2.getDrawingBufferSize(drawingSize);
    const scale = Math.min(0.75, 768 / Math.max(drawingSize.x, drawingSize.y));
    const width = Math.max(256, Math.round(drawingSize.x * scale)), height = Math.max(256, Math.round(drawingSize.y * scale)), target = water.getRenderTarget();
    if (target.width !== width || target.height !== height) target.setSize(width, height);
    last = uniforms.time.value;
    const background = scene2.background;
    scene2.background = getSky();
    const reflectionRenderer = Object.create(renderer2);
    if (skyScene) {
      reflectionRenderer.render = (world, virtualCamera) => {
        const clear = renderer2.autoClear;
        try {
          renderer2.autoClear = true;
          renderer2.render(skyScene, virtualCamera);
          renderer2.autoClear = false;
          renderer2.render(world, virtualCamera);
        } finally {
          renderer2.autoClear = clear;
        }
      };
      scene2.background = null;
    }
    const previousTarget = renderer2.getRenderTarget(), xr = renderer2.xr.enabled, shadows = renderer2.shadowMap.autoUpdate, visible = this.visible;
    try {
      capture.call(this, reflectionRenderer, scene2, camera2);
      uniforms.reflected.value = 1;
    } catch (error) {
      reflectionFailed = true;
      uniforms.reflected.value = 0;
      console.warn("Water reflection unavailable:", error.message);
    } finally {
      scene2.background = background;
      this.visible = visible;
      renderer2.xr.enabled = xr;
      renderer2.shadowMap.autoUpdate = shadows;
      renderer2.setRenderTarget(previousTarget);
    }
  };
  return { mesh: water, update(dt) {
    uniforms.time.value += dt;
    uniforms.lightDirection.value.copy(sunDirection);
  }, dispose() {
    disposed = true;
    water.removeFromParent();
    water.dispose();
    geometry.dispose();
  } };
}

// client/terrain111.js
var varyings = "varying vec4 vTerrainUv0;varying vec4 vTerrainUv1;varying vec4 vTerrainUv2;varying vec3 vTerrainWeights;\n";
function terrainMaterial111(textures) {
  const material = new T4.MeshPhongMaterial({ color: 16777215, specular: 1118481, shininess: 8 });
  material.name = "EpikBlox supplied matte terrain";
  material.customProgramCacheKey = () => "epik-supplied-terrain111";
  material.onBeforeCompile = (shader) => {
    for (const name of ["grass", "rock", "sand"]) shader.uniforms[name + "111"] = { value: textures[name] };
    shader.vertexShader = varyings + "attribute vec4 terrainUv0;attribute vec4 terrainUv1;attribute vec4 terrainUv2;attribute vec3 terrainWeights;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvTerrainUv0=terrainUv0;vTerrainUv1=terrainUv1;vTerrainUv2=terrainUv2;vTerrainWeights=terrainWeights;");
    shader.fragmentShader = varyings + `uniform sampler2D grass111;uniform sampler2D rock111;uniform sampler2D sand111;
   vec4 terrain111(vec4 uv){if(uv.w<.3)return texture2D(grass111,uv.xy);if(uv.z>.6)return texture2D(rock111,uv.xy);return texture2D(sand111,uv.xy);}
  ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", "diffuseColor*=terrain111(vTerrainUv0)*vTerrainWeights.x+terrain111(vTerrainUv1)*vTerrainWeights.y+terrain111(vTerrainUv2)*vTerrainWeights.z;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <specularmap_fragment>", "float specularStrength=.04;");
  };
  return material;
}
async function addEpikTerrain111(scene2, terrain, options = {}) {
  const textures = {}, loader = new T4.TextureLoader();
  let root, geometry, material, water, effects, disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    effects?.dispose();
    root?.removeFromParent();
    water?.dispose();
    geometry?.dispose();
    material?.dispose();
    Object.values(textures).forEach((t2) => t2.dispose());
  }
  try {
    for (const name of ["grass", "rock", "sand", "water"]) {
      const texture = await loader.loadAsync("/assets/terrain111/" + name + ".png");
      textures[name] = texture;
      texture.colorSpace = T4.SRGBColorSpace;
      texture.wrapS = texture.wrapT = T4.RepeatWrapping;
      texture.anisotropy = 4;
    }
    geometry = new T4.BufferGeometry();
    for (const [name, values] of Object.entries(buildTerrain105(terrain))) geometry.setAttribute(name, new T4.Float32BufferAttribute(values, name.startsWith("terrainUv") ? 4 : 3));
    geometry.computeBoundingSphere();
    material = terrainMaterial111(textures);
    const mesh = new T4.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.userData.terrainSurface = true;
    root = new T4.Group();
    root.name = "EpikBlox terrain";
    root.userData.worldShadowReceiver = true;
    root.userData.terrainRevision = 111;
    root.add(mesh);
    water = createTerrainWater(terrain, options);
    water.mesh.material.uniforms.suppliedWater111.value = textures.water;
    water.mesh.material.uniforms.suppliedWaterReady111.value = 1;
    root.add(water.mesh);
    scene2.add(root);
    effects = installWater106(water.mesh, terrain, scene2, options.skyScene, waterDepthAt);
    return { root, surfaces: [mesh], update(dt, camera2) {
      water.update(dt);
      effects.update(camera2);
    }, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

// qa/client111/terrain-entry.js
var status = document.getElementById("status");
var renderer = new T5.WebGLRenderer({ antialias: true });
renderer.setSize(1e3, 650);
renderer.setPixelRatio(1);
document.querySelector("main").append(renderer.domElement);
var scene = new T5.Scene();
scene.background = new T5.Color(10733807);
scene.add(new T5.HemisphereLight(16777215, 7829367, 2));
var light = new T5.DirectionalLight(16777215, 2);
light.position.set(20, 50, 10);
scene.add(light);
var camera = new T5.PerspectiveCamera(55, 1e3 / 650, 0.1, 2e3);
camera.position.set(42, 40, 48);
var controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.update();
var t = { columns: 24, rows: 24, cell: 2, origin: [-24, -24], bottom: -8, waterLevel: 0, heights: [], materials: [] };
for (let z = 0; z <= 24; z++) for (let x = 0; x <= 24; x++) t.heights.push(z > 16 ? -4 : 2 + Math.sin(x / 5) * Math.sin(z / 4) * 3);
for (let z = 0; z < 24; z++) for (let x = 0; x < 24; x++) t.materials.push(x < 8 ? "grass" : x < 16 ? "rock" : "sand");
var errors = 0;
renderer.debug.onShaderError = () => {
  errors++;
  status.textContent = "FAIL: shader error";
};
try {
  const view = await addEpikTerrain111(scene, t);
  await renderer.compileAsync(scene, camera);
  let frames = 0;
  renderer.setAnimationLoop(() => {
    view.update(1 / 60, camera);
    renderer.render(scene, camera);
    if (++frames === 60) status.textContent = errors ? "FAIL: shader error" : "PASS: four supplied textures loaded; terrain and water shaders compiled.";
  });
  document.getElementById("under").onclick = () => {
    camera.position.set(0, -2, 18);
    controls.target.set(0, -1, 0);
    controls.update();
    view.update(0, camera);
    status.textContent = "Underwater blue: " + scene.userData.underwater106;
  };
  document.getElementById("above").onclick = () => {
    camera.position.set(42, 40, 48);
    controls.target.set(0, 0, 0);
    controls.update();
    view.update(0, camera);
    status.textContent = "Above water restored: " + !scene.userData.underwater106;
  };
} catch (e) {
  status.textContent = "FAIL: " + e.message;
  throw e;
}
