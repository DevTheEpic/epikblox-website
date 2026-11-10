import {Buffer} from 'node:buffer';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {MAX_PARTS,PART_LIMIT_ERROR,MAX_AUXILIARY_OBJECTS,CLASSIC_PART_CLASSES,classicObjectCounter} from './part-limits.js';

export const PAGE_TYPE='application/vnd.epikblox.place-pages';
export const UPLOAD_TYPE=PAGE_TYPE+'+gzip';
export const MAX_COMPRESSED=48*1024*1024;
const MAX_RAW=512*1024*1024;
const MAX_LINE=5*1024*1024;
const targetBytes=384*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const encoder=new TextEncoder();

export function restorePublishedMapParts(world) {
  const refs=world?.classicPartRefs, scene=world?.classicPlace;
  if (!Array.isArray(scene?.objects) || !Array.isArray(refs) || refs.length!==world.parts?.length || !refs.length) return world;
  const inWorkspace=new Set(), outside=new Set();
  for (const entry of scene.objects) {
    if (entry.class==='Workspace' || inWorkspace.has(entry.parent)) inWorkspace.add(entry.id);
    else if (CLASSIC_PART_CLASSES.has(entry.class)) outside.add(entry.id);
  }
  if (!refs.some(id=>outside.has(id))) return world;
  const parts=[], classicPartRefs=[];
  for (let i=0;i<refs.length;i++) {
    if (!outside.has(refs[i])) { parts.push(world.parts[i]); classicPartRefs.push(refs[i]); }
  }
  return {...world,parts,classicPartRefs};
}

export function countWorldParts(world){
  if(!world.classicPlace)return world.parts.length;
  let count=0;
  for(const item of world.classicPlace.objects)if(CLASSIC_PART_CLASSES.has(item.class))count++;
  return count;
}

function* linesFor(section,rows){
  if(!rows)return;
  let group=[],size=0;
  for(const row of rows){
    const text=JSON.stringify(row);
    if(group.length && (size+text.length>targetBytes || group.length>=384)){
      yield '["'+section+'",['+group.join(',')+']]';group=[];size=0;
    }
    group.push(text);size+=text.length+1;
  }
  if(group.length)yield '["'+section+'",['+group.join(',')+']]';
}

export function* worldLines(world){
  const {parts,models,classicPlace,classicPartRefs,...header}=world;
  if(classicPlace)header.classicPlace={version:classicPlace.version,images:classicPlace.images};
  yield JSON.stringify(['meta',header]);
  yield* linesFor('parts',parts);
  yield* linesFor('models',models);
  yield* linesFor('refs',classicPartRefs);
  yield* linesFor('objects',classicPlace?.objects);
}

function assembler(){
  let world=null;
  const countObject=classicObjectCounter();
  const common=new Map();
  function intern(prop){
    if(!Array.isArray(prop)||prop.length!==3 || prop[1]==='Source' || prop[0]==='Ref' || prop[0]==='Content')return prop;
    const key=JSON.stringify(prop);
    if(key.length>180)return prop;
    const old=common.get(key);
    if(old)return old;
    if(common.size<8192)common.set(key,prop);
    return prop;
  }
  return {
    add(entry){
      if(!Array.isArray(entry)||entry.length!==2)throw Error('Invalid place page.');
      const [key,items]=entry;
      if(key==='meta'){
        if(world||!items||Array.isArray(items)||typeof items!=='object'||items.version!==1||
           ['parts','models','classicPartRefs','worldStorage'].some(k=>Object.hasOwn(items,k)))throw Error('Invalid place page header.');
        world={...items,parts:[]};
        if(world.classicPlace){
          if(world.classicPlace.version!==1||!world.classicPlace.images||Array.isArray(world.classicPlace.images))throw Error('Invalid classic place header.');
          world.classicPlace={version:1,images:world.classicPlace.images,objects:[]};world.classicPartRefs=[];
        }
        return;
      }
      if(!world||!Array.isArray(items)||items.length>1024)throw Error('Invalid or oversized place page.');
      if(key==='parts'){
        if(world.parts.length+items.length>MAX_PARTS)throw Error(PART_LIMIT_ERROR);
        world.parts.push(...items);
      }else if(key==='objects'&&world.classicPlace){
        for(const item of items){
          if(!Array.isArray(item?.properties)||item.properties.length>140)throw Error('Invalid per-object property list.');
          countObject(item);
          item.properties=item.properties.map(intern);world.classicPlace.objects.push(item);
        }
      }else if(key==='refs'&&world.classicPartRefs){
        if(world.classicPartRefs.length+items.length>MAX_PARTS)throw Error('Too many classic brick references.');
        world.classicPartRefs.push(...items);
      }else if(key==='models'){
        world.models??=[];
        if(world.models.length+items.length>MAX_AUXILIARY_OBJECTS)throw Error('Too many model or folder records.');
        world.models.push(...items);
      }else throw Error('Unsupported place page '+String(key).slice(0,48));
    },
    result(){if(!world)throw Error('Missing place page header.');return world;}
  };
}

async function readPages(stream,kind){
  let total=0,buffer='',body=null,pages=0;
  const assembly=assembler();
  const reader=stream.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  function line(text){
    if(text.length>MAX_LINE)throw Error('A single place page exceeds 5 MiB.');
    const entry=JSON.parse(text);
    if(!body){
      if(!Array.isArray(entry)||entry.length!==2||entry[0]!==kind||!entry[1]||typeof entry[1]!=='object'||Array.isArray(entry[1])||Object.hasOwn(entry[1],'world'))throw Error('Invalid place '+kind+' header.');
      body=entry[1];return;
    }
    assembly.add(entry);
    pages++;
  }
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      total+=value.byteLength;if(total>MAX_RAW)throw Error(kind==='request'?'Expanded place upload exceeds 512 MiB.':'Expanded place response exceeds 512 MiB.');
      buffer+=decoder.decode(value,{stream:true});let pos;
      while((pos=buffer.indexOf('\n'))>=0){if(pos)line(buffer.slice(0,pos));buffer=buffer.slice(pos+1);}
      if(buffer.length>MAX_LINE)throw Error('A single place page exceeds 5 MiB.');
    }
    buffer+=decoder.decode();if(buffer)line(buffer);
    if(!body)throw Error('Missing place '+kind+' header.');
    if(kind==='response' && body.pages!==undefined && body.pages!==pages)throw Error('Incomplete place response.');
    return {body,world:assembly.result()};
  }finally{await reader.cancel().catch(()=>{});}
}

export async function readPagedUpload(request){
  let compressed=0;
  if(!request.body)throw Error('Missing compressed place upload.');
  const limited=new TransformStream({transform(bytes,controller){
    compressed+=bytes.byteLength;if(compressed>MAX_COMPRESSED)throw Error('Compressed place upload exceeds 48 MiB.');
    controller.enqueue(bytes);
  }});
  const stream=request.body.pipeThrough(limited).pipeThrough(new DecompressionStream('gzip'));
  const {body,world}=await readPages(stream,'request');
  return {...body,world};
}

export async function readPagedRoom(response){
  if(!response.body)throw Error('Missing game room.');
  const {body,world}=await readPages(response.body,'response');
  if(body.field!=='world'||!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload)||Object.hasOwn(body.payload,'world'))throw Error('Invalid game room header.');
  return {...body.payload,world};
}

export const archived=world=>world?.worldStorage===1 && Array.isArray(world.pages);

export async function storeWorld(db,world,session){
  if(archived(world))return world;
  if(world.parts.length<1000 && (world.classicPlace?.objects?.length??0)<2000){
    let size=0;
    for(const line of worldLines(world)){
      size+=Buffer.byteLength(line);
      if(size>2*1024*1024)break;
    }
    if(size<=2*1024*1024)return world;
  }
  const chunks=db.collection('placeWorldPages'), pages=[];
  let operations=[],bytes=0;
  async function flush(){
    if(operations.length){await chunks.bulkWrite(operations,{ordered:true,...(session?{session}:{})});operations=[];}
  }
  for(const line of worldLines(world)){
    const raw=Buffer.from(line);
    bytes+=raw.length;if(bytes>MAX_RAW)throw Error('Expanded place exceeds 512 MiB.');
    const id=hash(raw);pages.push(id);
    operations.push({updateOne:{filter:{_id:id},update:{$setOnInsert:{size:raw.length,data:gzipSync(raw,{level:3}).toString('base64')}},upsert:true}});
    if(operations.length===12)await flush();
  }
  await flush();
  return {worldStorage:1,pages,bytes,...(world.classicPlace?{classicPlace:true,embeddedMedia:Object.keys(world.classicPlace.images).length>0}:{}),...(world.scripts?.length?{scripts:[true]}:{})};
}

async function* storedLines(db,world){
  for(let offset=0;offset<world.pages.length;offset+=12){
    const ids=world.pages.slice(offset,offset+12);
    const records=await db.collection('placeWorldPages').find({_id:{$in:ids}}).toArray();
    const index=new Map(records.map(row=>[row._id,row]));
    for(const id of ids){
      const row=index.get(id);
      if(!row || !(row.size>0 && row.size<=MAX_LINE))throw Error('A stored place page is missing or invalid.');
      const raw=gunzipSync(Buffer.from(row.data,'base64'),{maxOutputLength:row.size});
      if(raw.length!==row.size||hash(raw)!==id)throw Error('Stored place page checksum mismatch.');
      yield raw.toString('utf8');
    }
  }
}

export async function hasEmbeddedMedia(db, world) {
  if (!archived(world)) return Boolean(world?.classicPlace && Object.keys(world.classicPlace.images || {}).length);
  if (!world.classicPlace) return false;
  if (typeof world.embeddedMedia === 'boolean') return world.embeddedMedia;
  for await (const line of storedLines(db,{...world,pages:world.pages.slice(0,1)})) {
    const [section,header] = JSON.parse(line);
    if (section !== 'meta') throw Error('Invalid stored place header.');
    return Boolean(header.classicPlace && Object.keys(header.classicPlace.images || {}).length);
  }
  return false;
}

export async function loadWorld(db,world){
  if(!archived(world))return world;
  const assembly=assembler();
  for await(const line of storedLines(db,world))assembly.add(JSON.parse(line));
  return assembly.result();
}

export function pagedResponse(db,world,payload,field='world'){
  async function* generate(){
    yield JSON.stringify(['response',{field,payload,...(archived(world)?{pages:world.pages.length}:{})}])+'\n';
    const lines=archived(world)?storedLines(db,world):worldLines(world);
    for await(const line of lines)yield line+'\n';
  }
  const it=generate();
  return new Response(new ReadableStream({
    async pull(controller){try{const {value,done}=await it.next();if(done)controller.close();else controller.enqueue(encoder.encode(value));}catch(error){controller.error(error);}},
    async cancel(){await it.return();}
  }),{headers:{'Content-Type':PAGE_TYPE,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
