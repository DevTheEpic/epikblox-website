import {materialFor} from '/avatar-materials.js?v=2';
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
  const {createAvatarPreview}=await import('./avatar-preview.js');
  const host=document.createElement('div');
  const preview=await createAvatarPreview(host,{interactive:false,autoRotate:false});
  let queue=Promise.resolve();
  return (colors,username='',selection,equipped=[],face='Smile',catalog=false)=>queue=queue.catch(()=>{}).then(async()=>{
    preview.resize(catalog?320:280,catalog?320:400);
    await preview.setAppearance({colors,username,material:selection,equipped,face},catalog);
    return preview.snapshot();
  });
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
  const fallback=username?'/api/avatar-image?user='+encodeURIComponent(username):catalog&&equipped[0]?'/api/avatar-image?item='+encodeURIComponent(equipped[0]):null;
  let fallbackAttempts=0;
  image.onerror=fallback?()=>{if(revisions.get(image)!==revision||fallbackAttempts>=3)return;const attempt=++fallbackAttempts;setTimeout(()=>{if(revisions.get(image)===revision&&image.isConnected)image.src=fallback+'&retry='+attempt;},attempt*2500);}:null;
  image.src = fallback||loadingImage;
  image.style.visibility = 'visible';
  image.setAttribute('aria-busy','true');
  image.removeAttribute('title');

  // Static portraits already contain the real model, hats, face and clothing.
  // Keep them lightweight; only load WebGL when the image service fails.
  if(fallback){
    return new Promise(resolve=>{
      let attempts=0;
      image.onload=()=>{if(revisions.get(image)===revision){image.setAttribute('aria-busy','false');image.onload=image.onerror=null;}resolve();};
      image.onerror=()=>{
        if(revisions.get(image)!==revision){resolve();return;}
        if(attempts++===0){setTimeout(()=>{if(revisions.get(image)===revision)image.src=fallback+'&retry=1';},300);return;}
        image.onload=image.onerror=null;
        renderPreview().finally(resolve);
      };
    });
  }

  return renderPreview();
  async function renderPreview(){

  try {
    const draw = await createAvatarRenderer();

    if (revisions.get(image) !== revision) return;

    const key = JSON.stringify([String(username).trim().toLowerCase(),cleanColors(colors),materialFor(username,selection),equipped,face,catalog,Math.floor(Date.now()/60000)]);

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

    image.onerror=null;image.src = preview.src;
  } catch (error) {
    if (revisions.get(image) !== revision) return;

    image.src = fallback||unavailableImage;
    if(!fallback)image.title = 'Avatar could not load. Reload this page to retry.';
    console.warn('Avatar preview:',error.message);
  } finally {
    if (revisions.get(image) === revision) {
      image.setAttribute('aria-busy','false');
    }
  }
  }
}


export function paintCatalogAccessory(image,id){return paintAvatar(image,{},'','normal',[id],'Smile',true);}

export function paintCatalogClothing(image,id,kind){return paintAvatar(image,{},'','normal',[id],'Smile',kind);}
const lazyPreviews=new WeakMap();
let catalogObserver;
export function queueCatalogPreview(image,item){
  if(!('IntersectionObserver' in window)){return paintCatalogItem(image,item);}
  catalogObserver ||= new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const info=lazyPreviews.get(entry.target);catalogObserver.unobserve(entry.target);if(info)paintCatalogItem(entry.target,info);}}, {rootMargin:'100px'});
  lazyPreviews.set(image,item);image.src=loadingImage;catalogObserver.observe(image);
}
function paintCatalogItem(image,item){return ['shirt','pants','tshirt'].includes(item.kind)?paintCatalogClothing(image,item.id,item.kind):paintCatalogAccessory(image,item.id);}
