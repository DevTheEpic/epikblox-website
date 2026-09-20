// URL-backed controls shared by the empty catalog and games directory.
export function browse(config,render,defaults={}) {
  const query=document.getElementById('query');
  function read() {
    const params=new URLSearchParams(location.search),state={q:(params.get('q')||'').slice(0,100)};
    for(const [key,values] of Object.entries(config))state[key]=Object.hasOwn(values,params.get(key))?params.get(key):(defaults[key]||Object.keys(values)[0]);
    return state;
  }
  let state=read();
  function update(push=false) {
    query.value=state.q;
    const params=new URLSearchParams(state);
    if(!state.q)params.delete('q');
    if(push)history.pushState(null,'',location.pathname+'?'+params);
    document.querySelectorAll('[data-filter]').forEach(link=>{
      const key=link.dataset.filter,value=link.dataset.value;
      link.setAttribute('aria-current',String(state[key]===value));
      const target=new URLSearchParams(params);target.set(key,value);
      link.href=location.pathname+'?'+target;
    });
    render(state);
  }
  document.querySelectorAll('[data-filter]').forEach(link=>link.addEventListener('click',event=>{
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();state[link.dataset.filter]=link.dataset.value;update(true);
  }));
  document.getElementById('search').addEventListener('submit',event=>{event.preventDefault();state.q=query.value.trim().slice(0,100);update(true);});
  query.addEventListener('input',()=>{state.q=query.value.slice(0,100);render(state);});
  addEventListener('popstate',()=>{state=read();update();});
  update();
}
