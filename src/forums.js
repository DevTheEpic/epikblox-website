import {materialFor} from '../epikblox-blank/public/avatar-materials.js';
import { ObjectId } from 'mongodb';
import {ensurePlayerIds,publicPlayer,publicProjection} from './players.js';
import {filteredForumText} from './forum-filter.js';

export const FORUM_SECTIONS=[
  {id:'general',name:'General Discussion',description:'Meet other players and talk about EpikBlox.'},
  {id:'creations',name:'Creations & Building',description:'Share your builds, games, screenshots, and ideas.'},
  {id:'help',name:'Help & Support',description:'Ask questions and help other players.'},
  {id:'suggestions',name:'Suggestions',description:'Suggest improvements and discuss new features.'}
];

const reply = (data,status=200) => Response.json(data,{
  status,headers:{'Cache-Control':'no-store'}
});

const fail = (status,message) => {
  throw Object.assign(new Error(message),{status});
};

let indexed = false;

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) fail(400,'Write a message first.');

  let text = '', bytes = 0;
  const decoder = new TextDecoder();

  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;

      bytes += value.byteLength;

      if (bytes > 20000) {
        await reader.cancel();
        fail(413,'Message is too large.');
      }

      text += decoder.decode(value,{stream:true});
    }

    let data;

    try {
      data = JSON.parse(text+decoder.decode());
    } catch {
      fail(400,'Invalid message.');
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      fail(400,'Invalid message.');
    }

    return data;
  } finally {
    reader.releaseLock();
  }
}

async function addAuthors(database,posts) {
  if (!posts.length) return [];

  const users = await database.collection('users').find(
    {_id:{$in:posts.map(post=>post.authorId)}},
    {projection:publicProjection}
  ).toArray();

  const people = new Map(users.map(user=>[String(user._id),user]));
  const parts = ['head','torso','leftarm','rightarm','leftleg','rightleg'];

  return posts.map(post=>{
    const user = people.get(String(post.authorId));

    return {
      id:String(post._id),
      title:post.title===undefined?undefined:filteredForumText(post.title),
      body:filteredForumText(post.body),
      createdAt:post.createdAt,
      section:post.section||'general',
      author:user?publicPlayer(user):{
        playerId:null,
        username:user?.username || 'Deleted member',
        material:materialFor(user?.username,user?.data?.avatarMaterial),
        bodyColors:Object.fromEntries(
          Object.entries(user?.data?.bodyColors || {}).filter(
            ([part,color])=>
              parts.includes(part) &&
              typeof color==='string' &&
              /^#[0-9a-f]{6}$/i.test(color)
          )
        )
      }
    };
  });
}

async function postingDelay(database,userId) {
  const limits = database.collection('forum_cooldowns');
  const now = new Date();
  const until = new Date(now.getTime()+10000);

  const result = await limits.updateOne(
    {_id:userId,until:{$lte:now}},
    {$set:{until}}
  );

  if (result.matchedCount) return;

  try {
    await limits.insertOne({_id:userId,until});
  } catch (error) {
    if (error.code===11000) {
      fail(429,'Wait 10 seconds between posts.');
    }

    throw error;
  }
}

export async function handleForums(request,env,getSignedInUser,useDatabase) {
  try {
    const url = new URL(request.url);
    const route = url.pathname.replace(/\/+$/,'')
      .match(/^\/api\/forums(?:\/([a-f0-9]{24}))?$/i);

    if (!route) {
      return reply({error:'Forum page not found.'},404);
    }

    if (!['GET','POST'].includes(request.method)) {
      return new Response(null,{
        status:405,
        headers:{Allow:'GET, POST'}
      });
    }

    const after = url.searchParams.get('after');
    const before = url.searchParams.get('before');
    const tail = url.searchParams.get('tail')==='1';
    let section = url.searchParams.get('section')||'';

    if (after && !/^[a-f0-9]{24}$/i.test(after)) {
      fail(400,'Invalid page.');
    }
    if((before&&!/^[a-f0-9]{24}$/i.test(before))||(before&&after)||
      (after&&tail)||(section&&!FORUM_SECTIONS.some(item=>item.id===section)))fail(400,'Invalid forum section or page.');

    if (request.method==='POST') {
      if (request.headers.get('Origin')!==url.origin) {
        fail(403,'Forbidden.');
      }

      const type = request.headers.get('Content-Type')
        ?.split(';')[0].trim().toLowerCase();

      if (type!=='application/json') {
        fail(415,'Expected JSON.');
      }
    }

    const user = request.method==='POST'?await getSignedInUser(request,env):null;

    if (request.method==='POST'&&!user) {
      return reply({error:'Please log in.'},401);
    }

    if(request.method==='POST'){
      const restriction=communityRestriction(user,env);
      if(restriction)return restrictionResponse(restriction);
    }

    const topicId = route[1] ? new ObjectId(route[1]) : null;
    let body, title;

    if (request.method==='POST') {
      const data = await readBody(request);
      const fields = topicId ? ['body'] : ['title','body','section'];

      if (Object.keys(data).some(key=>!fields.includes(key))) {
        fail(400,'Invalid message fields.');
      }

      if (typeof data.body!=='string') {
        fail(400,'Write a message first.');
      }

      body = data.body.trim();

      if (!body || body.length>4000) {
        fail(400,'Messages must contain 1–4000 characters.');
      }

      if (!topicId) {
        section=data.section??'general';
        if(!FORUM_SECTIONS.some(item=>item.id===section))fail(400,'Choose a forum section.');
        if (typeof data.title!=='string') {
          fail(400,'Add a topic title.');
        }

        title = data.title.trim();

        if (title.length<3 || title.length>100) {
          fail(400,'Titles must contain 3–100 characters.');
        }
      }
    }

    if(request.method==='POST') {
      body=filteredForumText(body);
      if(title!==undefined)title=filteredForumText(title);
    }

    return await useDatabase(env,async database=>{
      await ensurePlayerIds(database);
      const topics = database.collection('forum_topics');
      const posts = database.collection('forum_posts');

      if (!indexed) {
        await posts.createIndex(
          {topicId:1,_id:1},
          {name:'forum_topic_posts'}
        );
        await topics.createIndex({section:1,_id:-1},{name:'forum_section_topics'});
        await topics.createIndex({authorId:1,_id:-1},{name:'forum_author_topics'});
        await posts.createIndex({authorId:1},{name:'forum_author_posts'});
        indexed = true;
      }

      const topic = topicId
        ? await topics.findOne({_id:topicId})
        : null;

      if (topicId && !topic) {
        fail(404,'Topic not found.');
      }

      if (request.method==='POST') {
        await postingDelay(database,user._id);

        const post = {
          authorId:user._id,
          body,
          createdAt:new Date()
        };

        if (topicId) {
          await posts.insertOne({...post,topicId});
          return reply({topicId:String(topicId)},201);
        }

        const result = await topics.insertOne({...post,title,section});

        return reply({
          topicId:String(result.insertedId)
        },201);
      }

      const filter = topicId ? {topicId} : section==='general'
        ? {$or:[{section:'general'},{section:{$exists:false}},{section:null}]}
        : section?{section}:{};
      if(!topicId&&before)fail(400,'Invalid topic page.');

      if (after) {
        filter._id = {
          [topicId?'$gt':'$lt']:new ObjectId(after)
        };
      }
      if(before)filter._id={$lt:new ObjectId(before)};
      const newestReplies=Boolean(topicId&&(tail||before));

      const rows = await (topicId?posts:topics).find(filter)
        .sort({_id:topicId&&!newestReplies?1:-1})
        .limit(21)
        .toArray();

      const visible = rows.slice(0,20);
      const next = rows.length>20 ? String(visible[19]._id) : null;

      if (topicId) {
        if(newestReplies)visible.reverse();
        const decorated = await addAuthors(database,[topic,...visible]);

        return reply({
          topic:decorated[0],
          posts:decorated.slice(1),
          next:newestReplies?null:next,
          previous:newestReplies&&next?String(visible[0]._id):null,
          replyCount:await posts.countDocuments({topicId})
        });
      }

      const summaries=visible.length?await posts.aggregate([
        {$match:{topicId:{$in:visible.map(topic=>topic._id)}}},
        {$group:{_id:'$topicId',count:{$sum:1},lastReplyAt:{$max:'$createdAt'}}}
      ]).toArray():[];
      const counts=new Map(summaries.map(row=>[String(row._id),row]));
      const sectionCounts=await topics.aggregate([
        {$group:{_id:{$ifNull:['$section','general']},topics:{$sum:1}}}
      ]).toArray();
      return reply({
        topics:(await addAuthors(database,visible)).map(topic=>({...topic,
          replyCount:counts.get(topic.id)?.count||0,lastReplyAt:counts.get(topic.id)?.lastReplyAt||topic.createdAt})),
        sections:FORUM_SECTIONS.map(item=>({...item,topics:sectionCounts.find(row=>row._id===item.id)?.topics||0})),
        section:section||null,next
      });
    });
  } catch (error) {
    if (error.status) {
      return reply({error:error.message},error.status);
    }

    console.error('Forum request failed:',error.name);

    return reply({
      error:'The forum could not load or save. Please try again.'
    },500);
  }
}
import {communityRestriction,restrictionResponse} from './community-policy.js';
