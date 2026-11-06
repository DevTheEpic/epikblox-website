// /pages/avatars.js
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var palette = {
  Yellow: "#f5cd30",
  Red: "#c4281c",
  Blue: "#0d69ac",
  Green: "#4b974b",
  Orange: "#da8541",
  Purple: "#7b2e8d",
  Pink: "#ff98dc",
  Brown: "#7c5c46",
  White: "#f2f3f3",
  Gray: "#a3a2a5",
  Black: "#1b2a35"
};
var defaults = {
  head: palette.Yellow,
  torso: palette.Blue,
  leftarm: palette.Yellow,
  rightarm: palette.Yellow,
  leftleg: palette.Green,
  rightleg: palette.Green
};
var task;
var pictures = /* @__PURE__ */ new Map();
function cleanColors(colors) {
  return Object.fromEntries(
    Object.entries(defaults).map(([part, color]) => [
      part,
      /^#[0-9a-f]{6}$/i.test(colors?.[part]) ? colors[part] : color
    ])
  );
}
var svg = (content) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="200" viewBox="0 0 140 200">' + content + "</svg>"
);
var loadingImage = svg(
  '<circle cx="70" cy="100" r="16" fill="none" stroke="#ddd" stroke-width="4"/><path d="M70 84a16 16 0 0 1 16 16" fill="none" stroke="#356da8" stroke-width="4" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 70 100" to="360 70 100" dur="0.8s" repeatCount="indefinite"/></path>'
);
var unavailableImage = svg(
  '<text x="70" y="97" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#555">Avatar unavailable</text><text x="70" y="112" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" fill="#555">Reload to retry</text>'
);
async function prepare() {
  const [T, { FBXLoader }, { DecalGeometry }] = await Promise.all([
    import("three"),
    import("three/addons/loaders/FBXLoader.js"),
    import("three/addons/geometries/DecalGeometry.js")
  ]);
  const response = await fetch("/src/Avatar.fbx", {
    signal: AbortSignal.timeout(2e4)
  });
  if (!response.ok || response.headers.get("content-type")?.includes("text/html")) {
    throw new Error("Avatar unavailable.");
  }
  const model = new FBXLoader().parse(
    await response.arrayBuffer(),
    "/src/"
  );
  const parts = {};
  model.traverse((part) => {
    if (part.isLight) part.visible = false;
    if (!part.isMesh) return;
    const name = part.name.toLowerCase().replace(/[^a-z]/g, "");
    part.material = new T.MeshPhongMaterial({
      color: defaults[name] || "#aaaaaa",
      shininess: 18
    });
    parts[name] = part;
  });
  const bounds = new T.Box3().setFromObject(model);
  const height = bounds.getSize(new T.Vector3()).y;
  if (!height || !Number.isFinite(height) || !parts.head || !parts.torso) {
    throw new Error("Avatar unavailable.");
  }
  model.scale.multiplyScalar(6 / height);
  model.position.sub(
    bounds.setFromObject(model).getCenter(new T.Vector3())
  );
  model.updateMatrixWorld(true);
  const scene = new T.Scene();
  scene.add(model, new T.HemisphereLight(16777215, 8947848, 2));
  const light = new T.DirectionalLight(16777215, 2);
  light.position.set(-3, 5, 8);
  scene.add(light);
  await Promise.all([
    ["head", "/src/Face.webp"],
    ["torso", "/src/Logo.png"]
  ].map(async ([name, url]) => {
    let texture;
    try {
      const file = await fetch(url, {
        signal: AbortSignal.timeout(12e3)
      });
      if (!file.ok) return;
      const image = await createImageBitmap(await file.blob());
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      image.close();
      texture = new T.CanvasTexture(canvas);
    } catch {
      return;
    }
    texture.colorSpace = T.SRGBColorSpace;
    const box = new T.Box3().setFromObject(parts[name]);
    const size = box.getSize(new T.Vector3());
    const point = box.getCenter(new T.Vector3());
    point.z = box.max.z;
    let width = size.x * 0.45;
    let height2 = size.y * 0.9;
    if (name === "torso") {
      const ratio = texture.image.width / texture.image.height;
      height2 = Math.min(size.x * 0.52 / ratio, size.y * 0.25);
      width = height2 * ratio;
      point.x = box.max.x - size.x * 0.08 - width / 2;
      point.y = box.max.y - size.y * 0.1 - height2 / 2;
    }
    const geometry = new DecalGeometry(
      parts[name],
      point,
      new T.Euler(),
      new T.Vector3(width, height2, size.z * 0.3)
    );
    const material = new T.MeshPhongMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      shininess: 10,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    scene.add(new T.Mesh(geometry, material));
  }));
  const camera = new T.OrthographicCamera(-2.8, 2.8, 4, -4, 0.1, 100);
  camera.position.set(-6, 4, 15);
  camera.lookAt(0, 0, 0);
  const renderer = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true
  });
  renderer.setSize(280, 400);
  renderer.outputColorSpace = T.SRGBColorSpace;
  return (colors) => {
    for (const [name, color] of Object.entries(cleanColors(colors))) {
      parts[name]?.material.color.set(color);
    }
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  };
}
function createAvatarRenderer() {
  if (!task) {
    let timer;
    task = Promise.race([
      prepare(),
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("Avatar loading timed out.")),
          45e3
        );
      })
    ]).catch((error) => {
      task = null;
      throw error;
    }).finally(() => clearTimeout(timer));
  }
  return task;
}
var revisions = /* @__PURE__ */ new WeakMap();
async function paintAvatar(image, colors) {
  const revision = (revisions.get(image) || 0) + 1;
  revisions.set(image, revision);
  image.src = loadingImage;
  image.setAttribute("aria-busy", "true");
  image.removeAttribute("title");
  try {
    const draw = await createAvatarRenderer();
    if (revisions.get(image) !== revision) return;
    const key = JSON.stringify(cleanColors(colors));
    if (!pictures.has(key)) {
      if (pictures.size >= 80) {
        pictures.delete(pictures.keys().next().value);
      }
      pictures.set(key, draw(colors));
    }
    image.src = pictures.get(key);
  } catch (error) {
    if (revisions.get(image) !== revision) return;
    image.src = unavailableImage;
    image.title = "Avatar could not load. Reload this page to retry.";
    console.warn("Avatar preview:", error.message);
  } finally {
    if (revisions.get(image) === revision) {
      image.setAttribute("aria-busy", "false");
    }
  }
}
export {
  createAvatarRenderer,
  defaults,
  paintAvatar,
  palette
};
