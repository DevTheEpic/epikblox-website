import {classicProperties} from './classic-properties.js';

const safeId = /^[A-Za-z0-9_{}:-]{1,96}$/;
const digest = /^[a-f0-9]{64}$/;
const roots = new Set('Workspace Players Lighting SoundService StarterPack RunService ScriptContext Selection ControllerService Debris JointsService Teams ServerScriptService ServerStorage ReplicatedStorage'.split(' '));
const partClasses = new Set(['Part','SpawnLocation','Seat','FlagStand']);
const joints = new Set(['Snap','Weld','Glue','Motor','Rotate','RotateP','RotateV']);
const components = {Vector3:3,Vector2:2,Color3:3,CoordinateFrame:12};
const integers = new Set(['int','int64','token','BrickColor']);
const legacyIds = new Set('1014475 1014476 1014609 1014610 1014611 1014616 1014617 1014618 1014631 1014650 1014651 1014652 1014653 1014654 1014655 1030776 1030777'.split(' '));
const maxImageBytes = 512 * 1024;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error(message); };
const validText = value => typeof value === 'string' && value.isWellFormed() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);

function content(value, cls, name, images, used) {
  if (value === null) return;
  if (!object(value) || Object.keys(value).length !== 1) fail('Invalid content for '+cls+'.'+name);
  if (typeof value.png === 'string' && digest.test(value.png) && Object.hasOwn(images,value.png) &&
      ['Texture','TextureId','TextureID'].includes(name) && ['Decal','Texture','SpecialMesh','Tool','HopperBin'].includes(cls)) {
    used.add(value.png);
    return;
  }
  if (typeof value.url === 'string') {
    const url = value.url;
    const asset = /^rbxasset:\/\/(textures|sounds|fonts|meshes|accessories|legacy|sky)\/([A-Za-z0-9 ._/-]{1,200})$/i.exec(url);
    if (asset && asset[2].split('/').every(piece => piece && piece !== '.' && piece !== '..')) {
      if (name === 'LinkedSource' && !/^rbxasset:\/\/legacy\/\d+\.lua$/.test(url)) fail('LinkedSource requires a bundled classic script.');
      if (name === 'LinkedSource' && !legacyIds.has(url.match(/\d+/)[0])) fail('Unknown bundled script.');
      return;
    }
    const legacy = /^(?:https?:\/\/www\.roblox\.com\/asset\/?\?id=|rbxassetid:\/\/)(\d+)$/.exec(url);
    if (legacy && legacyIds.has(legacy[1]) && (name !== 'LinkedSource' || !['1030776','1030777'].includes(legacy[1]))) return;
  }
  fail('Unsupported content in '+cls+'.'+name+'. Insert an original PNG or use a bundled asset.');
}

function frame(value, label) {
  const rows = [value.slice(3,6),value.slice(6,9),value.slice(9,12)];
  const dot = (a,b) => a.reduce((sum,n,i) => sum+n*b[i],0);
  for (let i=0;i<3;i++) for (let j=i;j<3;j++)
    if (Math.abs(dot(rows[i],rows[j])-(i===j?1:0))>.02) fail('Invalid rotation in '+label);
  const [a,b,c,d,e,f,g,h,i]=value.slice(3);
  if (Math.abs(a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g)-1)>.03) fail('Invalid rotation in '+label);
}

export function cleanClassicScene(scene) {
  if (!object(scene) || scene.version!==1 || !Array.isArray(scene.objects) || scene.objects.length>2500 || !object(scene.images))
    fail('Invalid classic place or more than 2,500 objects.');
  const images = scene.images, keys = Object.keys(images);
  if (keys.length>64) fail('A place can embed up to 64 distinct PNGs.');
  let total=0;
  for (const key of keys) {
    const encoded=images[key];
    if (!digest.test(key) || typeof encoded!=='string' || !encoded.length || encoded.length%4 ||
        encoded.length>4*Math.ceil(maxImageBytes/3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      fail('Invalid or oversized embedded PNG.');
    total += encoded.length;
  }
  if (total>3*1024*1024) fail('Embedded PNGs exceed the per-place image limit.');
  const seen=new Map(), rootClasses=new Set(), used=new Set(), refs=[];
  let properties=0, scriptBytes=0;
  for (const entry of scene.objects) {
    if (!object(entry) || typeof entry.id!=='string' || !safeId.test(entry.id) || seen.has(entry.id)) fail('Duplicate or invalid classic place referent.');
    const cls=entry.class, schema=Object.hasOwn(classicProperties,cls) && classicProperties[cls];
    if (!schema) fail('Unsupported classic class '+String(cls).slice(0,80));
    const root=entry.parent===null;
    const parent=root?null:seen.get(entry.parent);
    if (root!==roots.has(cls) || (root && rootClasses.has(cls)) || (!root && !parent)) fail('Invalid or missing parent for '+cls);
    const depth=root?0:parent.depth+1;
    if (depth>56) fail('Classic place hierarchy is too deep.');
    if (root) rootClasses.add(cls);
    if (!Array.isArray(entry.properties) || entry.properties.length>140 || (properties+=entry.properties.length)>130000) fail('Too many properties in this place.');
    const names=new Set();
    seen.set(entry.id,{cls,depth});
    for (const prop of entry.properties) {
      if (!Array.isArray(prop) || prop.length!==3) fail('Invalid property on '+cls);
      const [tag,name,v]=prop, label=cls+'.'+name;
      if (typeof name!=='string' || !Object.hasOwn(schema,name) || names.has(name)) fail('Unknown or repeated property '+label);
      if (schema[name]!==tag && !(name==='Source' && tag==='ProtectedString' && schema[name]==='string')) fail('Wrong property type for '+label);
      names.add(name);
      if (tag==='Content') content(v,cls,name,images,used);
      else if (tag==='Ref') {
        if (v!==null) {
          if (typeof v!=='string' || !safeId.test(v)) fail('Invalid reference on '+label);
          refs.push([cls,name,v]);
        }
      } else if (tag==='bool') {
        if (typeof v!=='boolean') fail('Invalid boolean on '+label);
      } else if (tag==='string' || tag==='ProtectedString') {
        if (!validText(v)) fail('Invalid text in '+label);
        const bytes=new TextEncoder().encode(v).length;
        if (bytes>(name==='Source'?131072:16384) || (name==='Name' && (!v.trim() || v.length>256))) fail('Invalid length for '+label);
        if (name==='Source' && (scriptBytes+=bytes)>1024*1024) fail('Place script sources exceed 1 MiB.');
      } else if (Object.hasOwn(components,tag)) {
        if (!Array.isArray(v) || v.length!==components[tag] || !v.every(n=>typeof n==='number' && Number.isFinite(n) && Math.abs(n)<=1e7)) fail('Invalid coordinates in '+label);
        if (tag==='CoordinateFrame') frame(v,label);
        if (name==='size' && partClasses.has(cls) && v.some(n=>n<=0 || n>2048)) fail('Invalid size for '+cls);
      } else if (integers.has(tag) || tag==='float' || tag==='double') {
        if (!Number.isFinite(v) || Math.abs(v)>1e9 || (integers.has(tag) && !Number.isSafeInteger(v))) fail('Invalid number on '+label);
      } else fail('Unsupported property type '+tag+' on '+label);
    }
  }
  if (!rootClasses.has('Workspace')) fail('A classic place requires Workspace.');
  for (const [cls,name,id] of refs) {
    const target=seen.get(id);
    if (!target) fail(cls+'.'+name+' points at a missing object.');
    if (joints.has(cls) && ['Part0','Part1'].includes(name) && !partClasses.has(target.cls)) fail(cls+'.'+name+' must reference a Part.');
  }
  if (used.size!==keys.length) fail('An embedded PNG has no image property pointing to it.');
  return {version:1,objects:scene.objects.map(({id,parent,class:cls,properties})=>({id,parent,class:cls,properties})),images};
}

export function publicClassicScene(scene) {
  const hidden=new Set(), used=new Set();
  let objects=[];
  for (const entry of scene.objects) {
    if (['ServerStorage','ServerScriptService'].includes(entry.class) || hidden.has(entry.parent)) { hidden.add(entry.id); continue; }
    let props=entry.properties;
    if (entry.class==='Script') props=[...props.filter(([,n])=>!['Source','LinkedSource','Disabled'].includes(n)),['bool','Disabled',true]];
    objects.push({...entry,properties:props});
  }
  objects=objects.map(entry=>({...entry,properties:entry.properties.map(([tag,name,value])=>{
    if (tag==='Content' && value?.png) used.add(value.png);
    return [tag,name,tag==='Ref' && hidden.has(value)?null:value];
  })}));
  return {version:1,objects,images:Object.fromEntries([...used].map(key=>[key,scene.images[key]]))};
}

export function cleanClassicRefs(refs,scene,count) {
  if (!Array.isArray(refs) || refs.length!==count || new Set(refs).size!==count) fail('Classic brick references do not match the map.');
  const parts=new Set(scene.objects.filter(item=>partClasses.has(item.class)).map(item=>item.id));
  if (!refs.every(ref=>parts.has(ref))) fail('The map references a missing classic brick.');
  return refs;
}
