import {paintAvatar} from '/avatars.js';

const $ = id => document.getElementById(id);

let next = null;
let version = 0;
let current = null;
let ready = false;
let posting = false;

const dates = new Intl.DateTimeFormat('en-US',{
  month:'long',day:'numeric',year:'numeric',
  hour:'numeric',minute:'2-digit'
});

async function api(path,body) {
  const response = await fetch(
    path,
    body === undefined ? {cache:'no-store'} : {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body)
    }
  );

  if (response.status === 401) {
    location.replace('/login');
    throw new Error('Please log in.');
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Request failed. Please try again.');
  }

  return data;
}

function card(post,topicLink=false) {
  const article = document.createElement('article');
  article.className = 'post';

  const image = new Image(100,145);
  image.className = 'avatar';
  image.alt = post.author.username+"'s avatar";

  paintAvatar(image,post.author.bodyColors,post.author.username,post.author.material);

  const content = document.createElement('div');
  content.className = 'content';

  if (topicLink) {
    const title = document.createElement('h2');
    const link = document.createElement('a');

    link.href = '#'+post.id;
    link.textContent = post.title;
    title.append(link);
    content.append(title);
  }

  const author = document.createElement('div');
  author.className = 'author';
  author.textContent = post.author.username;

  const time = document.createElement('time');
  const date = new Date(post.createdAt);

  if (!Number.isNaN(date.getTime())) {
    time.dateTime = date.toISOString();
    time.textContent = dates.format(date);
  }

  const message = document.createElement('p');
  message.className = 'message';
  message.textContent = topicLink && post.body.length > 160
    ? post.body.slice(0,160)+'…'
    : post.body;

  content.append(author,time,message);
  article.append(image,content);

  return article;
}

async function load(append=false) {
  const ticket = ++version;
  const id = location.hash.slice(1);

  ready = false;
  $('fields').disabled = true;
  $('more').disabled = true;
  $('notice').textContent = 'Loading...';

  if (!append) {
    if (current !== id) {
      $('editor').reset();
      current = id;
    }

    $('posts').replaceChildren();
    $('more').hidden = true;
    $('editor').hidden = true;
    $('heading').textContent = id ? 'Loading topic...' : 'Forums';
  }

  try {
    if (id && !/^[a-f0-9]{24}$/i.test(id)) {
      throw new Error('Topic not found.');
    }

    const data = await api(
      '/api/forums'+(id ? '/'+id : '')+
      (append && next ? '?after='+next : '')
    );

    if (ticket !== version) return;

    if (id) {
      $('heading').textContent = data.topic.title;

      if (!append) {
        $('posts').append(card(data.topic));
      }

      data.posts.forEach(post => {
        $('posts').append(card(post));
      });
    } else {
      data.topics.forEach(topic => {
        $('posts').append(card(topic,true));
      });
    }

    next = data.next;
    $('more').hidden = !next;
    $('title-row').hidden = Boolean(id);
    $('title').required = !id;
    $('title').disabled = Boolean(id);
    $('form-heading').textContent = id ? 'Reply to this topic' : 'Create a topic';
    $('send').textContent = id ? 'Post reply' : 'Create topic';
    $('editor').hidden = false;
    $('notice').textContent = $('posts').children.length
      ? ''
      : 'No topics yet. Create the first one!';

    ready = true;
  } catch (error) {
    if (ticket === version) {
      $('notice').textContent = error.message;
    }
  } finally {
    if (ticket === version) {
      $('fields').disabled = posting || !ready;
      $('more').disabled = false;
    }
  }
}

$('editor').onsubmit = async event => {
  event.preventDefault();

  if (posting || !ready) return;

  const id = location.hash.slice(1);
  const body = $('body').value.trim();
  const title = $('title').value.trim();

  if (!body || (!id && title.length < 3)) {
    $('notice').textContent = id ? 'Write a reply.' : 'Add a title and message.';
    return;
  }

  posting = true;
  $('fields').disabled = true;
  $('notice').textContent = 'Posting...';

  try {
    const result = await api(
      '/api/forums'+(id ? '/'+id : ''),
      id ? {body} : {title,body}
    );

    if (location.hash.slice(1) === id) {
      $('editor').reset();

      if (!id) {
        location.hash = result.topicId;
      } else {
        await load();
        $('notice').textContent = 'Your reply was posted.';
      }
    }
  } catch (error) {
    if (location.hash.slice(1) === id) {
      $('notice').textContent = error.message;
    }
  } finally {
    posting = false;
    $('fields').disabled = !ready;
  }
};

$('more').onclick = () => load(true);
$('refresh').onclick = () => load();
addEventListener('hashchange',() => load());
load();

