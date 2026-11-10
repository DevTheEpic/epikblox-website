import {loadWorld} from './world-pages.js';
import {publicBuildWorld} from './build-model.js';
import {activeBan} from './moderation.js';
import {canBuild} from './build-access.js';
import {verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';

export const canVisitBuild=user=>!!user&&Number.isSafeInteger(user.playerId)&&user.playerId>0&&!activeBan(user);
export const mayEditBuild=(game,user)=>canVisitBuild(user)&&!!game&&(game.owner===user.playerId||game.collaborators?.includes(user.playerId));
export const buildAccessQuery=user=>({$or:[{owner:user.playerId},{collaborators:user.playerId}]});
export const buildSummary=(game,user)=>({id:game.id,name:game.name,owner:game.owner,creator:game.creator,canPublish:game.owner===user.playerId,revision:game.revision,partCount:game.world?.parts?.length??game.partCount??0,updatedAt:game.updatedAt});
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const notFound=()=>reply({error:'Game not found or editing access removed.'},404);
const targetName=value=>typeof value==='string'&&/^[A-Za-z0-9_]{3,20}$/.test(value.trim())?value.trim().toLowerCase():null;
let indexes=null;
export async function ensureBuildIndexes(db){
  if(!indexes)indexes=(async()=>{
    if((await db.collection('counters').findOne({_id:'build-collaboration-indexes-v2'}))?.ready)return;
    await Promise.all([
      db.collection('privateBuildGames').createIndex({id:1},{unique:true,name:'private_build_id'}),
      db.collection('privateBuildGames').createIndex({owner:1,updatedAt:-1},{name:'private_build_owner'}),
      db.collection('privateBuildGames').createIndex({collaborators:1,updatedAt:-1},{name:'private_build_editors'}),
      db.collection('buildInvitations').createIndex({recipient:1,status:1,createdAt:1},{name:'build_incoming'}),
      db.collection('buildInvitations').createIndex({sender:1,status:1,createdAt:-1},{name:'build_outgoing'})
    ]);
    // Pre-upgrade invitations have no revocation generation. We cannot tell
    // which were left pending after a previous removal, so they must expire.
    await db.collection('buildInvitations').deleteMany({status:'pending',editorVersion:{$exists:false}});
    await db.collection('counters').updateOne({_id:'build-collaboration-indexes-v2'},{$set:{ready:true}},{upsert:true});
  })().catch(error=>{indexes=null;throw error;});
  return indexes;
}
export async function handleBuildCollaboration(request,env,user,useDatabase,readBody){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  return useDatabase(env,async db=>{
    const games=db.collection('privateBuildGames'),requests=db.collection('buildInvitations');
    if(path==='/api/build/dashboard'&&method==='GET'){
      const [incoming,outgoing,shared]=await Promise.all([
        requests.find({recipient:user.playerId,status:'pending'}).sort({createdAt:1}).limit(100).toArray(),
        requests.find({sender:user.playerId,status:'pending'}).sort({createdAt:-1}).limit(100).toArray(),
        games.find({collaborators:user.playerId},{projection:{world:0}}).sort({updatedAt:-1}).limit(100).toArray()
      ]);
      const publicRequest=r=>({id:r._id,kind:r.kind,gameId:r.gameId,gameName:r.gameName,senderName:r.senderName,recipientName:r.recipientName,createdAt:r.createdAt});
      return reply({canCreate:canBuild(user),incoming:incoming.map(publicRequest),outgoing:outgoing.map(publicRequest),shared:shared.map(g=>buildSummary(g,user))});
    }
    if(path==='/api/build/requestable'&&method==='GET'){
      const key=targetName(url.searchParams.get('username'));if(!key)return reply({error:'Enter an exact username.'},400);
      const target=await db.collection('users').findOne({usernameKey:key},{projection:{username:1,playerId:1}});
      if(!target)return reply({error:'Player not found.'},404);
      const places=await db.collection('publishedGames').find({owner:target.playerId},{projection:{id:1,name:1}}).limit(100).toArray();
      return reply({username:target.username,games:places.map(g=>({id:g.id||g._id,name:g.name}))});
    }
    const team=/^\/api\/build\/games\/([a-f0-9-]{36})\/team$/.exec(path);
    if(team&&method==='GET'){
      const game=await games.findOne({id:team[1],...buildAccessQuery(user)},{projection:{world:0}});if(!game)return notFound();
      const people=await db.collection('users').find({playerId:{$in:[game.owner,...(game.collaborators||[])]}},{projection:{username:1,playerId:1}}).toArray();
      return reply({canManage:game.owner===user.playerId,people:people.map(p=>({playerId:p.playerId,username:p.username,owner:p.playerId===game.owner}))});
    }
    const removal=/^\/api\/build\/games\/([a-f0-9-]{36})\/remove-editor$/.exec(path);
    if(removal&&method==='POST'){
      const data=await readBody(request);if(!Number.isSafeInteger(data.playerId)||data.playerId<1||data.playerId===user.playerId)return reply({error:'Choose an editor to remove.'},400);
      const session=db.client.startSession();try{return await session.withTransaction(async()=>{
        // The per-editor generation also invalidates an invitation issued from a
        // stale read while removal is in progress. Acceptance writes this same
        // game document, so Mongo retries concurrent accept/remove transactions.
        const changed=await games.updateOne({id:removal[1],owner:user.playerId},{$pull:{collaborators:data.playerId},$inc:{teamVersion:1,['editorVersions.'+data.playerId]:1}},{session});
        if(!changed.matchedCount)return notFound();
        await requests.deleteMany({gameId:removal[1],status:'pending',$or:[{kind:'invite',recipient:data.playerId},{kind:'request',sender:data.playerId}]},{session});
        return reply({removed:true});
      });}finally{await session.endSession();}
    }
    if(['/api/build/invite','/api/build/request'].includes(path)&&method==='POST'){
      const data=await readBody(request);if(!/^[a-f0-9-]{36}$/.test(data.gameId||''))return reply({error:'Choose a game.'},400);
      const game=await games.findOne({id:data.gameId},{projection:{world:0}});if(!game)return notFound();
      let target,kind=path.endsWith('/invite')?'invite':'request';
      if(kind==='invite'){
        if(game.owner!==user.playerId)return notFound();
        const key=targetName(data.username);if(!key)return reply({error:'Enter an exact username.'},400);
        target=await db.collection('users').findOne({usernameKey:key});
      }else{
        if(!await db.collection('publishedGames').findOne({_id:game.id}))return notFound();
        target=await db.collection('users').findOne({playerId:game.owner});
      }
      if(!canVisitBuild(target))return reply({error:'This player cannot edit right now.'},400);
      if(target.playerId===user.playerId||game.collaborators?.includes(kind==='invite'?target.playerId:user.playerId))return reply({error:'This player already has editing access.'},409);
      if((game.collaborators||[]).length>=23)return reply({error:'This game already has 24 editors.'},409);
      if(await requests.countDocuments({sender:user.playerId,status:'pending'})>=100)return reply({error:'You have too many pending requests.'},429);
      const requestId=game.id+':'+kind+':'+user.playerId+':'+target.playerId,now=new Date();
      const editor=kind==='invite'?target.playerId:user.playerId;
      await requests.updateOne({_id:requestId},{$set:{kind,gameId:game.id,gameName:game.name,owner:game.owner,editorVersion:game.editorVersions?.[editor]??0,sender:user.playerId,senderName:user.username,recipient:target.playerId,recipientName:target.username,status:'pending',updatedAt:now},$setOnInsert:{createdAt:now}},{upsert:true});
      return reply({sent:true});
    }
    const response=/^\/api\/build\/invitations\/([^/]+)\/respond$/.exec(path);
    if(response&&method==='POST'){
      const data=await readBody(request);if(typeof data.accept!=='boolean')return reply({error:'Choose accept or decline.'},400);
      let id;try{id=decodeURIComponent(response[1]);}catch{return notFound();}
      const session=db.client.startSession();try{return await session.withTransaction(async()=>{
        const invite=await requests.findOne({_id:id,recipient:user.playerId,status:'pending'},{session});if(!invite)return notFound();
        const game=await games.findOne({id:invite.gameId,owner:invite.owner},{session});if(!game)return notFound();
        const editor=invite.kind==='invite'?user.playerId:invite.sender;
        if(data.accept){
          if(!Number.isSafeInteger(invite.editorVersion)||invite.editorVersion!==(game.editorVersions?.[editor]??0))return notFound();
          const account=await db.collection('users').findOne({playerId:editor},{session});if(!canVisitBuild(account))return reply({error:'This player cannot edit right now.'},400);
          if((game.collaborators||[]).length>=23&&!game.collaborators.includes(editor))return reply({error:'This game already has 24 editors.'},409);
          if(invite.kind==='request'&&game.owner!==user.playerId)return notFound();
          await games.updateOne({_id:game._id},{$addToSet:{collaborators:editor},$inc:{teamVersion:1}},{session});
        }
        await requests.updateOne({_id:id,status:'pending'},{$set:{status:data.accept?'accepted':'declined',updatedAt:new Date()}},{session});
        return reply({accepted:data.accept,gameId:game.id});
      });}finally{await session.endSession();}
    }
    return notFound();
  });
}

// Render calls this with a signed request. Private maps are never exposed publicly.
export async function handleBuildStatus(request,env,useDatabase,readBody){
  let data;try{data=await readBody(request);if(request.method!=='POST'||!await verifyModerationRequest(env.MULTIPLAYER_SECRET,JSON.stringify(data),request.headers,'build-status'))return reply({error:'Forbidden.'},403);}catch{return reply({error:'Forbidden.'},403);}
  if(!Array.isArray(data.games)||data.games.length<1||data.games.length>8||data.games.some(g=>!/^[a-f0-9-]{36}$/.test(g.id||'')||!Number.isSafeInteger(g.revision)||!Array.isArray(g.players)||g.players.length>24||g.players.some(p=>!Number.isSafeInteger(p)||p<1)))return reply({error:'Invalid Build rooms.'},400);
  return useDatabase(env,async db=>{
    const games=db.collection('privateBuildGames'),meta=await games.find({id:{$in:data.games.map(g=>g.id)}},{projection:{world:0}}).toArray();
    const changed=meta.filter(g=>data.games.some(r=>r.id===g.id&&r.revision!==g.revision));
    const worlds=changed.length?await games.find({id:{$in:changed.map(g=>g.id)}},{projection:{id:1,name:1,world:1,revision:1,owner:1,collaborators:1}}).toArray():[];
    const found=new Map(meta.map(g=>[g.id,g]));for(const g of worlds){g.world=await loadWorld(db,g.world);found.set(g.id,g);}
    return reply({games:data.games.map(r=>{const g=found.get(r.id);return g?{id:g.id,name:g.name,revision:g.revision,allowed:r.players.filter(p=>p===g.owner||g.collaborators?.includes(p)),...(g.world?{world:publicBuildWorld(g.world)}:{})}:{id:r.id,allowed:[],missing:true};})});
  });
}
