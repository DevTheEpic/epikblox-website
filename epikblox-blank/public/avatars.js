import {materialFor} from '/avatar-materials.js?v=build-59';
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
// The portrait worker includes queue wait in its 16s budget; the edge allows
// 20s. Do not cancel a valid cold render at the old client-side 10s deadline.
const portraitTimeout=22000;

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
  '<text x="70" y="97" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#777">Avatar unavailable</text>'+
  '<text x="70" y="112" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" fill="#777">Tap to retry</text>'
);

async function prepare() {
  const {createAvatarPreview}=await import('./avatar-preview.js?v=build-59');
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
  portraitRetries.get(image)?.clear();
  portraitCancels.get(image)?.();
  const revision = (revisions.get(image) || 0)+1;

  revisions.set(image,revision);
  const appearance=encodeURIComponent(JSON.stringify([cleanColors(colors),selection,equipped,face]));
  const fallback=username?'/api/avatar-image?user='+encodeURIComponent(username)+'&appearance='+appearance+(catalog==='headshot'?'&view=headshot':''):catalog&&equipped[0]?'/api/avatar-image?item='+encodeURIComponent(equipped[0]):null;
  image.loading=catalog==='headshot'?'eager':'lazy';image.decoding='async';image.style.visibility='visible';
  image.setAttribute('aria-busy','true');image.removeAttribute('title');
  // A failed portrait stays lightweight; list failures must never start WebGL.
  if(fallback){
    return new Promise(resolve=>{
      let attempts=0,timer,done=false;
      const finish=()=>{if(done)return;done=true;clearTimeout(timer);image.onload=image.onerror=null;image.setAttribute('aria-busy','false');portraitCancels.delete(image);resolve();};
      const fail=()=>{if(revisions.get(image)!==revision){finish();return;}image.src=unavailableImage;image.title='Avatar unavailable. Tap to retry.';finish();
        const role=image.getAttribute('role'),tab=image.getAttribute('tabindex');image.setAttribute('role','button');image.tabIndex=0;
        const clear=()=>{image.removeEventListener('click',retry);image.removeEventListener('keydown',key);role===null?image.removeAttribute('role'):image.setAttribute('role',role);tab===null?image.removeAttribute('tabindex'):image.setAttribute('tabindex',tab);portraitRetries.delete(image);};
        const retry=event=>{event.preventDefault();event.stopPropagation();clear();queueAvatarPortrait(image,colors,username,selection,equipped,face,catalog);};
        const key=event=>{if(event.key==='Enter'||event.key===' ')retry(event);};
        image.addEventListener('click',retry);image.addEventListener('keydown',key);portraitRetries.set(image,{clear});
      };
      portraitCancels.set(image,()=>{finish();image.removeAttribute('src');});
      image.onload=finish;
      image.onerror=()=>{
        clearTimeout(timer);
        if(attempts++<3&&image.isConnected){
          timer=setTimeout(()=>{if(revisions.get(image)===revision&&image.isConnected){image.src=fallback+'&retry='+attempts;timer=setTimeout(fail,portraitTimeout);}else finish();},[500,1500,3000][attempts-1]);
        }else fail();
      };
      timer=setTimeout(fail,portraitTimeout);image.src=fallback;
    });
  }
  image.src=loadingImage;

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
const lazyPreviews=new WeakMap(),portraitCancels=new WeakMap(),portraitRetries=new WeakMap();
let catalogObserver,activePreviews=0;
const previewQueue=[];
function inView(image){const b=image.getBoundingClientRect();return b.bottom>=0&&b.top<=innerHeight+100&&b.right>=0&&b.left<=innerWidth;}
function pump(){
  while(activePreviews<2&&previewQueue.length){
    const image=previewQueue.shift(),paint=lazyPreviews.get(image);if(!paint||!image.isConnected)continue;
    lazyPreviews.delete(image);activePreviews++;
    Promise.resolve().then(paint).catch(()=>{}).finally(()=>{activePreviews--;pump();});
  }
}
function queuePreview(image,paint){
  cancelAvatarPreview(image);lazyPreviews.set(image,paint);image.src=loadingImage;image.loading='lazy';image.decoding='async';
  if(!('IntersectionObserver' in window)){previewQueue.push(image);queueMicrotask(pump);return;}
  catalogObserver ||= new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){catalogObserver.unobserve(entry.target);previewQueue.push(entry.target);}pump();},{rootMargin:'100px'});
  catalogObserver.observe(image);
}
export function cancelAvatarPreview(image){portraitRetries.get(image)?.clear();catalogObserver?.unobserve(image);lazyPreviews.delete(image);portraitCancels.get(image)?.();revisions.set(image,(revisions.get(image)||0)+1);image.onload=image.onerror=null;}
export function queueCatalogPreview(image,item){queuePreview(image,()=>['shirt','pants','tshirt'].includes(item.kind)?paintCatalogClothing(image,item.id,item.kind):paintCatalogAccessory(image,item.id));}
export function queueAvatarPortrait(image,...args){queuePreview(image,()=>paintAvatar(image,...args));}
globalThis.addEventListener?.('pagehide',()=>{catalogObserver?.disconnect();previewQueue.length=0;});

// Back/Forward must recreate previews and lazy observers disposed on pagehide.
globalThis.addEventListener?.('pageshow',event=>{if(event.persisted)location.reload();});
