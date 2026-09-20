const params=new URLSearchParams(location.search);
const input=document.getElementById('news-query');
input.value=(params.get('q')||'').slice(0,100);
function filter(){
  const query=input.value.trim().toLowerCase(),month=params.get('month'),category=params.get('category');let visible=0;
  document.querySelectorAll('.journal-post').forEach(post=>{
    post.hidden=!post.textContent.toLowerCase().includes(query)||(Boolean(month)&&!post.querySelector('time').dateTime.startsWith(month))||(Boolean(category)&&category!=='updates');
    if(!post.hidden)visible++;
  });
  document.getElementById('news-empty').hidden=visible>0;
}
input.addEventListener('input',filter);
document.getElementById('news-search').addEventListener('submit',event=>{event.preventDefault();const q=input.value.trim();if(q)params.set('q',q);else params.delete('q');history.replaceState(null,'','/news'+(params.size?'?'+params:''));filter();});
filter();
