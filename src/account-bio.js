import {activeBan,bannedResponse} from './moderation.js';
import {filteredForumText} from './forum-filter.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function cleanBio(value){
  if(typeof value!=='string'||value.length>500)throw Error('Use 500 characters or fewer.');
  return filteredForumText(value.normalize('NFKC').replace(/\r\n?/g,'\n').replace(/[\p{Cc}\p{Cf}]/gu,c=>c==='\n'?'\n':' ').trim()).slice(0,500);
}
export async function handleAccountBio(request,env,getUser,useDatabase){
  if(request.method!=='POST')return reply({error:'Use POST.'},405);
  if(request.headers.get('Origin')!==new URL(request.url).origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Forbidden.'},403);
  const user=await getUser(request,env);
  if(!user)return reply({error:'Please log in.'},401);
  if(activeBan(user))return bannedResponse(user);
  if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'Expected JSON.'},415);
  let bio;const reader=request.body?.getReader();if(!reader)return reply({error:'Missing bio.'},400);
  try{let length=0,text='',decoder=new TextDecoder();for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>4096){await reader.cancel();return reply({error:'Bio is too long.'},413);}text+=decoder.decode(value,{stream:true});}bio=cleanBio(JSON.parse(text+decoder.decode()).bio);}
  catch(error){return reply({error:error instanceof SyntaxError?'Invalid bio.':error.message},400);}finally{reader.releaseLock();}
  return useDatabase(env,async db=>{const result=await db.collection('users').updateOne({_id:user._id},{$set:{'data.bio':bio,updatedAt:new Date()}});return result.matchedCount?reply({saved:true,bio}):reply({error:'Account not found.'},401);});
}
