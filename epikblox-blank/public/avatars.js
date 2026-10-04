import {attachAccessories,attachCreationAccessories,prepareAccessories} from './accessories.js';
import {materialFor} from '/avatar-materials.js?v=1';
import {loadCreationInfos} from './creations.js';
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
  const [T,{FBXLoader}] = await Promise.all([
    import('three'),
    import('three/addons/loaders/FBXLoader.js')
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

  const {createAvatarSurfaces,setAvatarFace,setAvatarClothing} = await import('/avatar-surfaces.js?v=6');
  const addAvatarSurfaces = await createAvatarSurfaces();
  addAvatarSurfaces(model,parts);

  const {createBustusOverride} = await import('/bustus-override.js?v=4');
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

  const grey=new T.MeshPhongMaterial({color:'#a3a3a3',shininess:12});
  let queue = Promise.resolve();
  return (colors,username='',selection,equipped=[],face='Smile',catalog=false) => {
    const render = queue.then(async () => {
      bustusOverride.restore(scene);
      for (const [name,color] of Object.entries(cleanColors(colors))) {
        parts[name]?.material.color.set(color);
      }

      await bustusOverride.apply(scene,parts,username,selection);
      if(equipped.length)await prepareAccessories();
      attachAccessories(model,parts,equipped);
      await attachCreationAccessories(model,parts,equipped);
      await setAvatarFace(parts,face);
      await setAvatarClothing(parts,await loadCreationInfos(equipped));
      let materials;
      if(catalog){
        materials=new Map(Object.values(parts).filter(p=>p.isMesh).map(p=>[p,p.material]));
        for(const part of materials.keys())part.material=grey;
        const box=new T.Box3().setFromObject(parts.head);
        model.traverse(part=>{if(part.userData.accessoryId||part.userData.creationId)box.union(new T.Box3().setFromObject(part));});
        const center=box.getCenter(new T.Vector3());
        camera.position.copy(center).add(new T.Vector3(-6,2.4,12));camera.lookAt(center);camera.updateMatrixWorld(true);
        let half=0;
        for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
          const corner=new T.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);
          half=Math.max(half,Math.abs(corner.x),Math.abs(corner.y));
        }
        half*=1.12;
        camera.left=-half;camera.right=half;camera.top=half;camera.bottom=-half;
        renderer.setSize(320,320);
      }else{
        camera.left=-2.8;camera.right=2.8;camera.top=4;camera.bottom=-4;camera.position.set(-6,4,15);camera.lookAt(0,0,0);renderer.setSize(280,400);
      }
      camera.updateProjectionMatrix();renderer.render(scene,camera);
      if(materials)for(const [part,material] of materials)part.material=material;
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

export async function paintAvatar(image,colors,username='',selection,equipped=[],face='Smile',catalog=false) {
  const revision = (revisions.get(image) || 0)+1;

  revisions.set(image,revision);
  image.src = loadingImage;
  image.style.visibility = 'visible';
  image.setAttribute('aria-busy','true');
  image.removeAttribute('title');

  try {
    const draw = await createAvatarRenderer();

    if (revisions.get(image) !== revision) return;

    const key = JSON.stringify([String(username).trim().toLowerCase(),cleanColors(colors),materialFor(username,selection),equipped,face,catalog]);

    if (!pictures.has(key)) {
      if (pictures.size >= 80) {
        pictures.delete(pictures.keys().next().value);
      }

      const pending = draw(cleanColors(colors),username,selection,equipped,face,catalog);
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


export function paintCatalogAccessory(image,id){return paintAvatar(image,{},'','normal',[id],'Smile',true);}
