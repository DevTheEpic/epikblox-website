import {permissionsFor} from './moderation.js';

const MAX_BYTES=262144;
const MAX_FACES=100;
const RESERVED=new Set(['smile','frown']);
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const slug=name=>name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32).replace(/-+$/g,'');
const encode=bytes=>{
  let text='';
  for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(text);
};
const decode=text=>Uint8Array.from(atob(text),char=>char.charCodeAt(0));
const imageType=bytes=>{
  const png=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];
  if(bytes.length>8&&png.every((value,i)=>bytes[i]===value))return 'image/png';
  const text=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
  if(bytes.length>12&&text(0,4)==='RIFF'&&text(8,12)==='WEBP')return 'image/webp';
  return null;
};

export async function handleFaces(request,env,getSignedInUser,useDatabase) {
  const url=new URL(request.url);

  if(url.pathname==='/api/faces'&&request.method==='GET') {
    return useDatabase(env,async db=>{
      const faces=await db.collection('faces').find({},{projection:{name:1}}).sort({createdAt:1}).limit(MAX_FACES).toArray();
      return reply({faces:faces.map(face=>({id:face._id,name:face.name}))});
    });
  }

  const match=url.pathname.match(/^\/api\/faces\/([a-z0-9-]{1,32})\/image$/);
  if(match&&request.method==='GET') {
    return useDatabase(env,async db=>{
      const face=await db.collection('faces').findOne({_id:match[1]},{projection:{data:1,type:1}});
      if(!face)return reply({error:'Not found'},404);
      return new Response(decode(face.data),{headers:{'Content-Type':face.type,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
    });
  }

  if(url.pathname==='/api/admin/faces') {
    if(request.method!=='POST')return reply({error:'Use POST.'},405);
    const user=await getSignedInUser(request,env);
    if(!permissionsFor(user).includes('faces'))return reply({error:'Not found'},404);
    if(request.headers.get('Origin')!==url.origin)return reply({error:'Invalid origin.'},403);

    const name=(url.searchParams.get('name')||'').trim();
    const id=slug(name);
    if(!/^[A-Za-z0-9 _-]{1,24}$/.test(name)||!id||RESERVED.has(id))return reply({error:'Use a name of 1 to 24 letters, numbers, spaces, dashes or underscores.'},400);

    const declared=request.headers.get('Content-Type')?.split(';')[0].trim();
    if(!['image/png','image/webp'].includes(declared))return reply({error:'Upload a PNG or WebP image.'},400);

    if(Number(request.headers.get('Content-Length')||0)>MAX_BYTES)return reply({error:'The image must be 256 KB or smaller.'},413);

    const bytes=new Uint8Array(await request.arrayBuffer());
    if(!bytes.length||bytes.length>MAX_BYTES)return reply({error:'The image must be 256 KB or smaller.'},413);
    if(imageType(bytes)!==declared)return reply({error:'The file is not a valid image of that type.'},400);

    return useDatabase(env,async db=>{
      const faces=db.collection('faces');
      if(await faces.countDocuments({})>=MAX_FACES)return reply({error:'The face limit has been reached.'},409);
      try{
        await faces.insertOne({_id:id,name,type:declared,data:encode(bytes),createdAt:new Date(),createdBy:user.playerId});
      }catch(error){
        if(error?.code===11000)return reply({error:'A face with that name already exists.'},409);
        throw error;
      }
      return reply({face:{id,name}},201);
    });
  }

  return reply({error:'Not found'},404);
}
