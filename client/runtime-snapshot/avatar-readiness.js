import {avatarSurfaceLayout} from './avatar-surfaces.js?v=build-59';
export async function warmAvatar(renderer,model,parts,scene,camera){
  if(renderer.isSoftwareRenderer)return;
  const textures=new Set();
  model.traverse(p=>{for(const m of Array.isArray(p.material)?p.material:[p.material])if(m)for(const value of Object.values(m))if(value?.isTexture)textures.add(value);});
  for(const part of Object.values(parts)){
    const layout=avatarSurfaceLayout(part);if(!layout)continue;
    for(const value of [...Object.values(layout.textures),layout.face,layout.shirt,layout.top,layout.bottom])if(value?.isTexture)textures.add(value);
  }
  if(typeof renderer.initTexture==='function')for(const texture of textures)renderer.initTexture(texture);
  if(typeof renderer.compileAsync==='function')await renderer.compileAsync(model,camera,scene);
  else renderer.compile?.(model,camera,scene);
}
