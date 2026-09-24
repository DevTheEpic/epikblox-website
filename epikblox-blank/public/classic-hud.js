import {playerColor} from './player-colors.js';
import {badgeFor} from './player-badges.js';
import {EPIKCOLA_SLOT} from './epikcola-config.js';

export function createClassicHUD({equip,reset,resetInput,allowedTools=[1,2,3,4]}) {
  const style=document.createElement('style');
  style.textContent=`
    @font-face{font-family:EpikFont;src:url('/font.ttf')}
    #classic-hud{font-family:EpikFont,Arial,sans-serif;position:fixed;inset:0;pointer-events:none;z-index:8}
    #classic-reset{position:absolute;right:126px;top:max(12px,env(safe-area-inset-top));padding:12px 16px;background:#eee;border:2px solid #333;color:#111;font:16px EpikFont,Arial;pointer-events:auto}
    #player-list{position:absolute;right:max(12px,env(safe-area-inset-right));top:72px;width:205px;max-height:36dvh;overflow:auto;background:#7778;color:white;font-size:15px;pointer-events:auto}
    #player-list table{border-collapse:collapse;width:100%;table-layout:fixed}#player-list th{background:#7779;color:white;font-weight:normal;text-align:right;font-size:12px}
    #player-list th:first-child{text-align:left;width:65%}#player-list td{padding:3px 5px;text-align:right}#player-list td:first-child{text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:1px 1px #333}
    #player-list .player-cell{display:flex;align-items:center;min-width:0}#player-list .player-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#player-list .player-badge{flex:none;width:18px;height:18px;margin:-4px 0 -4px 5px}
    #classic-health{position:absolute;right:max(32px,env(safe-area-inset-right));bottom:125px;display:flex;align-items:center;flex-direction:column;gap:5px;color:#2222ed;font-size:18px}
    #health-track{position:relative;width:11px;height:145px;background:#ea2424;border:1px solid #9998}
    #health-fill{position:absolute;bottom:0;left:0;width:100%;height:100%;background:#71d400;transition:height .1s}
    #classic-inventory{position:absolute;bottom:max(12px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);max-width:calc(100vw - 24px);display:flex;flex-direction:column;align-items:center;pointer-events:auto}
    #inventory-toggle{width:56px;height:24px;flex:none;padding:0;margin:0 0 3px;background:#555b;border:1px solid #aaa;color:#fff;font:17px Arial,sans-serif;border-radius:0;cursor:pointer;touch-action:manipulation;line-height:20px;text-shadow:1px 1px #333}
    #inventory-toggle:hover,#inventory-toggle:focus-visible{background:#777d;border-color:#fff}#inventory-toggle:focus-visible{outline:2px solid #f5f500;outline-offset:2px}
    #classic-tools{display:flex;gap:4px;max-width:100%;overflow-x:auto}
    #classic-tools[hidden]{display:none}
    #classic-tools button[hidden]{display:none}
    #classic-tools button{position:relative;flex:0 0 68px;width:68px;height:80px;padding:0;background:#8887;border:2px solid transparent;cursor:pointer;color:white;font:12px EpikFont,Arial,sans-serif;touch-action:manipulation}
    #classic-tools button[aria-pressed=true]{border-color:#f5f500;background:#777a}#classic-tools img{display:block;object-fit:contain;width:60px;height:56px;margin:auto;image-rendering:auto;pointer-events:none}
    #classic-tools .key{position:absolute;bottom:2px;left:4px}#classic-tools .tool-name{display:block;font-size:11px}
    #classic-hud[data-touch=true] #classic-health{bottom:320px;right:14px}#classic-hud[data-touch=true] #health-track{height:85px}
    #classic-hud[data-touch=true] #classic-tools button{width:64px;height:66px}#classic-hud[data-touch=true] #classic-tools img{width:48px;height:43px}
    @media(max-width:500px),(max-height:500px){#player-list{width:175px;font-size:12px}#classic-tools button{width:60px;height:62px}#classic-tools img{width:45px;height:42px}#classic-tools .tool-name{font-size:10px}#classic-health{font-size:14px}}
    @media(max-width:500px) and (min-height:501px){#classic-hud[data-touch=true] #classic-inventory{bottom:160px}}
    @media(max-height:500px) and (min-width:501px){#classic-hud[data-touch=true] #classic-health{top:135px;bottom:auto;right:4px;font-size:12px}#classic-hud[data-touch=true] #health-track{height:50px}}
    @media(min-width:501px) and (min-height:501px){#classic-hud[data-touch=true] #classic-inventory{bottom:36px}}
  `;
  document.head.append(style);
  const root=document.createElement('div');root.id='classic-hud';
  root.dataset.touch=String(navigator.maxTouchPoints>0||matchMedia('(any-pointer:coarse)').matches);
  root.innerHTML=`<section id="player-list" aria-label="Players"><table><thead><tr><th>Player List</th><th>KOs</th><th>WOs</th></tr></thead><tbody></tbody></table></section><div id="classic-health" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div id="health-track"><div id="health-fill"></div></div><span>Health</span></div><section id="classic-inventory" aria-label="Inventory"><button id="inventory-toggle" type="button" aria-controls="classic-tools" aria-expanded="true" aria-label="Minimize inventory" title="Minimize inventory"><span aria-hidden="true">▼</span></button><nav id="classic-tools" aria-label="Tools"></nav></section><button id="classic-reset" type="button">Reset</button>`;
  document.body.append(root);
  const tools=root.querySelector('#classic-tools'),rows=root.querySelector('tbody'),health=root.querySelector('#classic-health'),fill=root.querySelector('#health-fill');
  const names=['Rocket','Sword','Slingshot','Superball','Timebomb','Paintball','Trowel','Delete','Grab','Copy','Boombox','EpikCola'],icons=['Rocket.png','Sword128.png','Slingshot.png','Superball.png','Bomb.png','PaintballIcon.png','Wall.png','Hammer.png','GameTool.png','Clone.png','/assets/boombox/BoomboxIcon.png','/assets/epikcola/icon.png?v=2'];
  let selection=0,dead=false;
  const toggle=root.querySelector('#inventory-toggle');
  toggle.addEventListener('pointerdown',e=>e.stopPropagation());
  toggle.addEventListener('click',e=>{
    e.stopPropagation();resetInput();
    tools.hidden=!tools.hidden;
    toggle.setAttribute('aria-expanded',String(!tools.hidden));
    const label=tools.hidden?'Show inventory':'Minimize inventory';
    toggle.setAttribute('aria-label',label);toggle.title=label;
    toggle.firstElementChild.textContent=tools.hidden?'▲':'▼';
  });
  const resetButton=root.querySelector("#classic-reset");resetButton.addEventListener("click",()=>{if(!dead){resetInput();reset();}});
  function choose(slot){if(dead||!allowedTools.includes(slot))return;selection=selection===slot?0:slot;equip(selection);paint();}
  names.forEach((name,i)=>{
    if(!allowedTools.includes(i+1)&&i+1!==EPIKCOLA_SLOT)return;
    const b=document.createElement('button');b.type='button';b.dataset.slot=String(i+1);b.hidden=!allowedTools.includes(i+1);b.setAttribute('aria-label','Equip '+name);b.setAttribute('aria-pressed','false');
    b.innerHTML=`<img alt="" src="${icons[i].startsWith('/')?icons[i]:'/assets/2008/'+icons[i]}"><span class="tool-name">${name}</span><span class="key">${i===11?'C':i===10?'B':(i+1)%10}</span>`;
    let lastTouch=-Infinity;
    b.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      if(e.pointerType==='touch'||e.pointerType==='pen'){
        e.preventDefault();lastTouch=performance.now();choose(i+1);
      }
    });
    b.addEventListener('click',e=>{if(e.detail===0||performance.now()-lastTouch>700)choose(i+1);});tools.append(b);
  });
  function paint(){[...tools.children].forEach((b,i)=>{b.setAttribute('aria-pressed',String(selection===Number(b.dataset.slot)));b.disabled=dead;});}
  function onKey(e){if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.target.isContentEditable)return;const lower=e.key.toLowerCase(),key=e.key==='0'?10:lower==='b'?11:lower==='c'?EPIKCOLA_SLOT:Number(e.key);if(allowedTools.includes(key)){e.preventDefault();choose(key);}}
  addEventListener('keydown',onKey);
  let lastRoster='';
  return {
    get slot(){return selection;},
    status(own){
      if(!own)return;
      if(typeof own.epikColaAllowed==='boolean'){
        allowedTools=allowedTools.filter(slot=>slot!==EPIKCOLA_SLOT);
        if(own.epikColaAllowed)allowedTools.push(EPIKCOLA_SLOT);
        tools.querySelector('[data-slot="12"]').hidden=!own.epikColaAllowed;
      }
      dead=!!own.dead;resetButton.disabled=dead;selection=own.equipped??selection;paint();
      const max=Math.max(1,own.maxHealth||100),amount=Math.min(max,Math.max(0,own.health??100));
      health.setAttribute('aria-valuenow',String(Math.round(amount)));health.setAttribute('aria-valuemax',String(max));
      fill.style.height=(100*amount/max)+'%';
    },
    players(players){
      const roster=players.map(p=>[p.id,p.name,p.kos||0,p.wipeouts||0,p.nameColor||playerColor(p.name)]);const key=JSON.stringify(roster);if(key===lastRoster)return;lastRoster=key;
      rows.replaceChildren();for(const [id,name,kos,wos,color] of roster){const tr=document.createElement('tr');for(const text of [name,kos,wos]){const td=document.createElement('td');td.textContent=String(text);tr.append(td);}const cell=tr.firstChild;cell.style.color=color;const badge=badgeFor(name);if(badge){const box=document.createElement('div');box.className='player-cell';const label=document.createElement('span');label.className='player-name';label.textContent=name;const icon=document.createElement('img');icon.className='player-badge';icon.src=badge.src;icon.alt='';icon.title=badge.title;box.append(label,icon);cell.replaceChildren(box);}rows.append(tr);}
    },
    destroy(){removeEventListener('keydown',onKey);root.remove();style.remove();}
  };
}

