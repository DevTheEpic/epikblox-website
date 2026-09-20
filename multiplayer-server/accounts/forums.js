import {materialFor} from '../avatar-materials.js';
import { ObjectId } from 'mongodb';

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
    {projection:{username:1,'data.bodyColors':1,'data.avatarMaterial':1}}
  ).toArray();

  const people = new Map(users.map(user=>[String(user._id),user]));
  const parts = ['head','torso','leftarm','rightarm','leftleg','rightleg'];

  return posts.map(post=>{
    const user = people.get(String(post.authorId));

    return {
      id:String(post._id),
      title:post.title,
      body:post.body,
      createdAt:post.createdAt,
      author:{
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

    if (after && !/^[a-f0-9]{24}$/i.test(after)) {
      fail(400,'Invalid page.');
    }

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

    const user = await getSignedInUser(request,env);

    if (!user) {
      return reply({error:'Please log in.'},401);
    }

    const topicId = route[1] ? new ObjectId(route[1]) : null;
    let body, title;

    if (request.method==='POST') {
      const data = await readBody(request);
      const fields = topicId ? ['body'] : ['title','body'];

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
        if (typeof data.title!=='string') {
          fail(400,'Add a topic title.');
        }

        title = data.title.trim();

        if (title.length<3 || title.length>100) {
          fail(400,'Titles must contain 3–100 characters.');
        }
      }
    }

    return await useDatabase(env,async database=>{
      const topics = database.collection('forum_topics');
      const posts = database.collection('forum_posts');

      if (!indexed) {
        await posts.createIndex(
          {topicId:1,_id:1},
          {name:'forum_topic_posts'}
        );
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

        const result = await topics.insertOne({...post,title});

        return reply({
          topicId:String(result.insertedId)
        },201);
      }

      const filter = topicId ? {topicId} : {};

      if (after) {
        filter._id = {
          [topicId?'$gt':'$lt']:new ObjectId(after)
        };
      }

      const rows = await (topicId?posts:topics).find(filter)
        .sort({_id:topicId?1:-1})
        .limit(21)
        .toArray();

      const visible = rows.slice(0,20);
      const next = rows.length>20 ? String(visible[19]._id) : null;

      if (topicId) {
        const decorated = await addAuthors(database,[topic,...visible]);

        return reply({
          topic:decorated[0],
          posts:decorated.slice(1),
          next
        });
      }

      return reply({
        topics:await addAuthors(database,visible),
        next
      });
    });
  } catch (error) {
    if (error.status) {
      return reply({error:error.message,...(error.code === 'DATABASE_UNAVAILABLE' ? {code:error.code} : {})},error.status);
    }

    console.error('Forum request failed:',error.name);

    return reply({
      error:'The forum could not load or save. Please try again.'
    },500);
  }
}
