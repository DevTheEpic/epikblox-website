import {paintAvatar} from '/avatars.js?v=build-53';
import {$,element,playerLink,icon,api,time} from '/pages/community.js';

const definitions=[['general','General Discussion'],['creations','Creations & Building'],['help','Help & Support'],['suggestions','Suggestions']];
for(const [id,name] of definitions){const option=element('option','',name);option.value=id;$('section').append(option);}
let revision=0,next=null,previous=null,current='',posting=false,ready=false,loadingPage=false;
let controller;
function route() {
  const hash=location.hash.slice(1);
  if(/^[a-f0-9]{24}$/i.test(hash))return {id:hash,section:''};
  if(hash.startsWith('topic/'))return {id:hash.slice(6),section:''};
  if(hash.startsWith('section/'))return {id:'',section:hash.slice(8)};
  if(hash)return {invalid:true};
  return {id:'',section:''};
}
const sectionName=id=>definitions.find(([key])=>key===id)?.[1]||'General Discussion';
function breadcrumb(section,title) {
  const root=element('a','','Forums');root.href='/forums';$('breadcrumbs').replaceChildren(root);
  if(section){const link=element('a','',sectionName(section));link.href='#section/'+section;$('breadcrumbs').append(element('span','','›'),link);}
  if(title)$('breadcrumbs').append(element('span','','›'),element('span','',title));
}
function setComposer(topic,section) {
  (topic?$('composer-bottom'):$('composer-top')).append($('editor'));
  $('editor').hidden=false;
  $('topic-fields').hidden=Boolean(topic);
  $('title').required=!topic;$('title').disabled=Boolean(topic);$('section').disabled=Boolean(topic);
  $('section').value=section||'general';
  $('form-heading').textContent=topic?'Reply to this topic':'Create a topic';
  $('send').textContent=topic?'Post reply':'Create topic';
  $('body').placeholder=topic?'Join the conversation…':'What would you like to share?';
}
function postCard(post,original=false) {
  const article=element('article','forum-post');article.id='post-'+post.id;
  const author=element('aside','post-author');
  author.append(playerLink(post.author,'author-name'));
  const avatar=new Image(90,130);avatar.alt=post.author.username+"'s character";
  const avatarLink=playerLink(post.author);avatarLink.textContent='';avatarLink.append(avatar);
  author.append(avatarLink);
  if(post.author.playerId)author.append(element('span','muted','Player #'+post.author.playerId));
  const content=element('div','post-content');
  const header=element('div','post-meta');header.append(element('span','',original?'Original post':'Reply'),time(post.createdAt));
  content.append(header,element('p','post-message',post.body));article.append(author,content);
  paintAvatar(avatar,post.author.bodyColors,post.author.username,post.author.material,post.author.equippedItems||[],post.author.face);
  return article;
}
function topicRow(topic) {
  const row=element('tr');const topicCell=element('td','topic-cell');
  const title=element('a','topic-title',topic.title);title.href='#topic/'+topic.id;
  const detail=element('div','topic-detail');detail.append(playerLink(topic.author),' · ',element('span','',sectionName(topic.section)));
  const text=element('div');text.append(title,detail);topicCell.append(icon('topic'),text);
  const replies=element('td','number-column',String(topic.replyCount));
  const last=element('td','last-column');last.append(time(topic.lastReplyAt));
  row.append(topicCell,replies,last);return row;
}
function showSections(sections) {
  $('sections').replaceChildren();
  for(const section of sections){
    const link=element('a','forum-section');link.href='#section/'+section.id;
    const detail=element('div');detail.append(element('h3','',section.name),element('p','muted',section.description));
    link.append(icon('forum_status'),detail,element('span','section-total',section.topics+' topics'));
    $('sections').append(link);
  }
}
function bottom() {requestAnimationFrame(()=>requestAnimationFrame(()=>$('topic-end').scrollIntoView({block:'end',behavior:'instant'})));}
$('jump-bottom').onclick=bottom;

async function load(mode='replace') {
  const page=route();const append=mode==='more',older=mode==='earlier';
  if(mode!=='replace'&&loadingPage)return;
  if(mode==='replace'){controller?.abort();controller=new AbortController();loadingPage=false;}
  const ticket=++revision;loadingPage=true;ready=false;
  $('fields').disabled=true;$('more').disabled=true;$('earlier').disabled=true;
  $('notice').textContent=older?'Loading earlier replies…':'Loading forums…';
  if(mode==='replace'){
    next=previous=null;
    $('topics-panel').hidden=true;$('section-panel').hidden=true;$('thread').hidden=true;$('editor').hidden=true;
    if(current!==location.hash){$('editor').reset();current=location.hash;}
  }
  try{
    if(page.invalid||(page.id&&!/^[a-f0-9]{24}$/i.test(page.id))||(page.section&&!definitions.some(([id])=>id===page.section)))throw new Error('Forum page not found.');
    const query=new URLSearchParams();
    if(page.section)query.set('section',page.section);
    if(append&&next)query.set('after',next);
    if(page.id){if(older&&previous)query.set('before',previous);else query.set('tail','1');}
    const data=await api('/api/forums'+(page.id?'/'+page.id:'')+'?'+query,undefined,controller.signal);
    if(ticket!==revision)return;
    if(page.id){
      const topic=data.topic;$('heading').textContent=topic.title;$('subtitle').textContent=sectionName(topic.section);
      breadcrumb(topic.section,topic.title);$('thread').hidden=false;
      $('back-section').href='#section/'+topic.section;
      if(older){
        const anchor=$('posts').firstElementChild;const top=anchor?.getBoundingClientRect().top;
        $('posts').prepend(...data.posts.map(post=>postCard(post)));
        if(anchor)scrollBy(0,anchor.getBoundingClientRect().top-top);
      }else{
        $('original-post').replaceChildren(postCard(topic,true));
        $('posts').replaceChildren(...data.posts.map(post=>postCard(post)));
      }
      previous=data.previous;$('earlier').hidden=!previous;
      $('reply-count').textContent=data.replyCount+' '+(data.replyCount===1?'reply':'replies');
      if(!older){setComposer(true,topic.section);bottom();}
    }else{
      $('heading').textContent=page.section?sectionName(page.section):'EpikBlox Forums';
      $('subtitle').textContent=page.section?data.sections.find(s=>s.id===page.section).description:'A place to build, share, and help each other.';
      breadcrumb(page.section);if(!append)setComposer(false,page.section);
      $('section-panel').hidden=Boolean(page.section);if(!page.section)showSections(data.sections);
      $('topics-panel').hidden=false;$('topics-heading').textContent=page.section?'Topics in this section':'Recent Topics';
      if(!append)$('topics').replaceChildren();
      $('topics').append(...data.topics.map(topicRow));
      next=data.next;$('more').hidden=!next;$('empty').hidden=Boolean($('topics').children.length);
      if(mode==='replace')scrollTo({top:0,behavior:'instant'});
    }
    $('notice').textContent='';ready=true;
  }catch(error){if(ticket===revision&&error.name!=='AbortError')$('notice').textContent=error.message;}
  finally{if(ticket===revision){loadingPage=false;$('fields').disabled=posting||!ready;$('more').disabled=false;$('earlier').disabled=false;}}
}
$('editor').onsubmit=async event=>{
  event.preventDefault();if(posting||!ready)return;
  const page=route(),hash=location.hash;
  const body=$('body').value.trim(),title=$('title').value.trim();
  if(!body||(!page.id&&title.length<3))return;
  posting=true;$('fields').disabled=true;$('notice').textContent='Posting…';
  try{
    const result=await api('/api/forums'+(page.id?'/'+page.id:''),page.id?{body}:{body,title,section:$('section').value});
    if(location.hash!==hash)return;
    $('editor').reset();
    if(page.id){await load();$('notice').textContent='Your reply was posted.';}
    else location.hash='topic/'+result.topicId;
  }catch(error){if(location.hash===hash)$('notice').textContent=error.message;}
  finally{posting=false;$('fields').disabled=!ready;}
};
$('refresh').onclick=()=>load();$('more').onclick=()=>load('more');$('earlier').onclick=()=>load('earlier');
addEventListener('hashchange',()=>load());
load();
