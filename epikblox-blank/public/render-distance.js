export const RENDER_DISTANCES=[
  {label:"Normal",half:32,size:2048},
  {label:"Far",half:64,size:2048},
  {label:"Farther",half:128,size:4096},
  {label:"Max",half:256,size:4096}
];

const STORAGE_KEY="epik-render-distance";
const BASE_TEXEL=64/2048;

export function shadowSettings(level,maxTexture=2048) {
  const size=Math.min(level.size,maxTexture);
  const offset=142+(level.half-32)*2;
  const far=Math.round(offset*2+16);
  const texel=2*level.half/size;
  return {
    half:level.half,
    size,
    offset,
    far,
    texel,
    bias:-0.0002*300/far,
    normalBias:0.05*Math.max(1,texel/BASE_TEXEL)
  };
}

export function savedLevel(storage) {
  try {
    const index=RENDER_DISTANCES.findIndex(level=>level.label===storage?.getItem(STORAGE_KEY));
    return index===-1?0:index;
  } catch {
    return 0;
  }
}

export function createRenderDistance(onChange,storage=globalThis.localStorage) {
  const style=document.createElement("style");
  style.textContent=`
    #render-distance{position:fixed;right:220px;top:max(12px,env(safe-area-inset-top));height:46px;padding:0 8px;background:#eee;border:2px solid #333;color:#111;font:16px EpikFont,Arial,sans-serif;z-index:8;pointer-events:auto}
    @media(max-width:700px){#render-distance{right:12px;top:max(70px,calc(env(safe-area-inset-top) + 58px));height:36px;font-size:13px}}
  `;
  document.head.append(style);
  const select=document.createElement("select");
  select.id="render-distance";
  select.title="Render distance";
  select.setAttribute("aria-label","Render distance");
  RENDER_DISTANCES.forEach((level,index)=>{
    const option=document.createElement("option");
    option.value=String(index);
    option.textContent="Distance: "+level.label;
    select.append(option);
  });
  let current=savedLevel(storage);
  select.value=String(current);
  select.addEventListener("pointerdown",event=>event.stopPropagation());
  select.addEventListener("change",()=>{
    current=Number(select.value);
    try {
      storage?.setItem(STORAGE_KEY,RENDER_DISTANCES[current].label);
    } catch {
      current=Number(select.value);
    }
    onChange(RENDER_DISTANCES[current]);
    select.blur();
  });
  document.body.append(select);
  onChange(RENDER_DISTANCES[current]);
  return {
    get level(){return RENDER_DISTANCES[current];},
    destroy(){select.remove();style.remove();}
  };
}
