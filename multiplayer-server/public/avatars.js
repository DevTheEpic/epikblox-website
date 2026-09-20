import {materialFor} from '/avatar-materials.js?v=1';
export const palette = {
  Yellow:'#f5cd30',
  Red:'#c4281c',
  Blue:'#0d69ac',
  Green:'#4b974b',
  Orange:'#da8541',
  Purple:'#7b2e8d',
  Pink:'#ff98dc',
  Brown:'#7c5c46',
  White:'#f2f3f3',
  Gray:'#a3a2a5',
  Black:'#1b2a35'
};

export const defaults = {
  head:palette.Yellow,
  torso:palette.Blue,
  leftarm:palette.Yellow,
  rightarm:palette.Yellow,
  leftleg:palette.Green,
  rightleg:palette.Green
};

let task;
const pictures = new Map();
const revisions = new WeakMap();

function cleanColors(colors) {
  return Object.fromEntries(
    Object.entries(defaults).map(([part,color]) => [
      part,
      /^#[0-9a-f]{6}$/i.test(colors?.[part]) ? colors[part] : color
    ])
  );
}

function svg(content) {
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="200" viewBox="0 0 140 200">'+
    content+
    '</svg>'
  );
}

const loadingImage = svg(
  '<circle cx="70" cy="100" r="16" fill="none" stroke="#ddd" stroke-width="4"/>'+
  '<path d="M70 84a16 16 0 0 1 16 16" fill="none" stroke="#356da8" stroke-width="4" stroke-linecap="round">'+
  '<animateTransform attributeName="transform" type="rotate" from="0 70 100" to="360 70 100" dur="0.8s" repeatCount="indefinite"/>'+
  '</path>'
);

const unavailableImage = svg(
  '<text x="70" y="97" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#555">Avatar unavailable</text>'+
  '<text x="70" y="112" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" fill="#555">Reload to retry</text>'
);

async function prepare() {
  const [T,{FBXLoader},{DecalGeometry}] = await Promise.all([
    import('three'),
    import('three/addons/loaders/FBXLoader.js'),
    import('three/addons/geometries/DecalGeometry.js')
  ]);

  const response = await fetch('/src/Avatar.fbx',{
    signal:AbortSignal.timeout(20000)
  });

  if (
    !response.ok ||
    response.headers.get('content-type')?.includes('text/html')
  ) {
    throw new Error('Avatar file could not load.');
  }

  const model = new FBXLoader().parse(
    await response.arrayBuffer(),
    '/src/'
  );

  const parts = {};

  model.traverse(part => {
    if (part.isLight) part.visible = false;
    if (!part.isMesh) return;

    const name = part.name.toLowerCase().replace(/[^a-z]/g,'');

    part.material = new T.MeshPhongMaterial({
      color:defaults[name] || '#aaaaaa',
      shininess:18
    });

    parts[name] = part;
  });

  const bounds = new T.Box3().setFromObject(model);
  const height = bounds.getSize(new T.Vector3()).y;

  if (
    !height ||
    !Number.isFinite(height) ||
    !parts.head ||
    !parts.torso
  ) {
    throw new Error('Avatar model is invalid.');
  }

  model.scale.multiplyScalar(6/height);
  model.position.sub(
    bounds.setFromObject(model).getCenter(new T.Vector3())
  );
  model.updateMatrixWorld(true);

  const scene = new T.Scene();
  scene.add(model,new T.HemisphereLight(0xffffff,0x888888,2));

  const light = new T.DirectionalLight(0xffffff,2);
  light.position.set(-3,5,8);
  scene.add(light);

  await Promise.all([
    ['head','/src/Face.webp'],
    ['torso','/src/Logo.png']
  ].map(async ([name,url]) => {
    let texture;

    try {
      const file = await fetch(url,{
        signal:AbortSignal.timeout(12000)
      });

      if (!file.ok) return;

      const bitmap = await createImageBitmap(await file.blob());
      const canvas = document.createElement('canvas');

      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap,0,0);
      bitmap.close();

      texture = new T.CanvasTexture(canvas);
    } catch {
      return;
    }

    texture.colorSpace = T.SRGBColorSpace;

    const box = new T.Box3().setFromObject(parts[name]);
    const size = box.getSize(new T.Vector3());
    const point = box.getCenter(new T.Vector3());

    point.z = box.max.z;

    let width = size.x*.45;
    let height = size.y*.9;

    if (name === 'torso') {
      const ratio = texture.image.width/texture.image.height;

      height = Math.min(size.x*.52/ratio,size.y*.25);
      width = height*ratio;

      point.x = box.max.x-size.x*.08-width/2;
      point.y = box.max.y-size.y*.1-height/2;
    }

    const geometry = new DecalGeometry(
      parts[name],
      point,
      new T.Euler(),
      new T.Vector3(width,height,size.z*.3)
    );

    const material = new T.MeshPhongMaterial({
      map:texture,
      transparent:true,
      depthWrite:false,
      shininess:10,
      polygonOffset:true,
      polygonOffsetFactor:-2,
      polygonOffsetUnits:-2
    });

    scene.add(new T.Mesh(geometry,material));
  }));
  const {createAvatarSurfaces} = await import('/avatar-surfaces.js?v=1');
  const addAvatarSurfaces = await createAvatarSurfaces();
  addAvatarSurfaces(model,parts);

  const {createBustusOverride} = await import('/bustus-override.js?v=2');
  const bustusOverride = await createBustusOverride();
  const camera = new T.OrthographicCamera(-2.8,2.8,4,-4,.1,100);
  camera.position.set(-6,4,15);
  camera.lookAt(0,0,0);

  const renderer = new T.WebGLRenderer({
    alpha:true,
    antialias:true,
    preserveDrawingBuffer:true
  });

  renderer.setSize(280,400);
  renderer.outputColorSpace = T.SRGBColorSpace;

  let queue = Promise.resolve();
  return (colors,username='',selection) => {
    const render = queue.then(async () => {
      bustusOverride.restore(scene);
      for (const [name,color] of Object.entries(cleanColors(colors))) {
        parts[name]?.material.color.set(color);
      }

      await bustusOverride.apply(scene,parts,username,selection);
      renderer.render(scene,camera);
      return renderer.domElement.toDataURL('image/png');
    });
    queue = render.catch(() => {});
    return render;
  };
}

export function createAvatarRenderer() {
  if (!task) {
    let timer;

    task = Promise.race([
      prepare(),
      new Promise((resolve,reject) => {
        timer = setTimeout(
          () => reject(new Error('Avatar loading timed out.')),
          45000
        );
      })
    ]).catch(error => {
      task = null;
      throw error;
    }).finally(() => clearTimeout(timer));
  }

  return task;
}

export async function paintAvatar(image,colors,username='',selection) {
  const revision = (revisions.get(image) || 0)+1;

  revisions.set(image,revision);
  image.src = loadingImage;
  image.style.visibility = 'visible';
  image.setAttribute('aria-busy','true');
  image.removeAttribute('title');

  try {
    const draw = await createAvatarRenderer();

    if (revisions.get(image) !== revision) return;

    const key = JSON.stringify([String(username).trim().toLowerCase(),cleanColors(colors),materialFor(username,selection)]);

    if (!pictures.has(key)) {
      if (pictures.size >= 80) {
        pictures.delete(pictures.keys().next().value);
      }

      const pending = draw(cleanColors(colors),username,selection);
      pictures.set(key,pending);
      pending.catch(() => {
        if (pictures.get(key) === pending) pictures.delete(key);
      });
    }

    const preview = new Image();
    preview.src = await pictures.get(key);
    await preview.decode();

    if (revisions.get(image) !== revision) return;

    image.src = preview.src;
  } catch (error) {
    if (revisions.get(image) !== revision) return;

    image.src = unavailableImage;
    image.title = 'Avatar could not load. Reload this page to retry.';
    console.warn('Avatar preview:',error.message);
  } finally {
    if (revisions.get(image) === revision) {
      image.setAttribute('aria-busy','false');
    }
  }
}

