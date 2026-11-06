export function createBuildLoading({document:page=document,reload=()=>location.reload(),timeout=90000}={}) {
  const overlay=page.getElementById('build-loading'),label=page.getElementById('loading-text');
  let connected=false,built=false,state='loading',timer;
  const retry=page.createElement('button');retry.type='button';retry.textContent='Retry loading';retry.hidden=true;retry.addEventListener('click',reload);
  const back=page.createElement('a');back.href='/build';back.textContent='Return to Build';back.hidden=true;overlay.append(retry,' ',back);
  function finish(){if(state==='error'||!connected||!built)return;clearTimeout(timer);state='ready';overlay.hidden=true;}
  const api={get state(){return state;},stage(message){if(state==='error')return;connected=false;state='loading';overlay.hidden=false;label.textContent=message;},count(){},world(){},
    ready(){connected=true;finish();},built(){built=true;finish();},
    fail(message){clearTimeout(timer);state='error';overlay.hidden=false;label.textContent=message;retry.hidden=false;back.hidden=false;},
    dispose(){clearTimeout(timer);}
  };
  timer=setTimeout(()=>api.fail('Build is taking too long to load. Check your connection, then retry.'),timeout);
  return api;
}
