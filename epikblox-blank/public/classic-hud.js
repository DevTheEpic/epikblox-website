import {playerColor} from './player-colors.js';
import {badgeFor} from './player-badges.js';
import {roleFor} from './chat-roles.js';
import {EPIKCOLA_SLOT} from './epikcola-config.js';

export function createClassicHUD({equip,resetInput,allowedTools=[1,2,3,4],customTools=null}) {
  const style=document.createElement('style');
  style.textContent=`
    @font-face{font-family:EpikFont;src:url('/font.ttf')}
    #classic-hud{font-family:EpikFont,Arial,sans-serif;position:fixed;inset:0;pointer-events:none;z-index:8}
    #player-list{position:absolute;right:max(12px,env(safe-area-inset-right));top:72px;width:205px;max-height:36dvh;overflow:auto;background:#7778;color:white;font-size:15px;pointer-events:auto}
    #player-list table{border-collapse:collapse;width:100%;table-layout:fixed}#player-list th{background:#7779;color:white;font-weight:normal;text-align:right;font-size:12px}
    #player-list th:first-child{text-align:left;width:65%}#player-list td{padding:3px 5px;text-align:right}#player-list td:first-child{text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:1px 1px #333}
    #player-list .player-cell{display:flex;align-items:center;min-width:0}#player-list .player-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#player-list .player-badge{flex:none;width:18px;height:18px;margin:-4px 0 -4px 5px}
    #classic-health{position:absolute;left:50%;bottom:max(5px,env(safe-area-inset-bottom));transform:translateX(-50%);width:170px;height:15px;pointer-events:none}
    #health-track{position:relative;width:170px;height:15px}
    #health-track svg{position:absolute;left:0;top:0;display:block;width:170px;height:15px}
    #health-fill{position:absolute;left:0;top:0;width:170px;height:15px;overflow:hidden}
    #classic-inventory{--pack-height:min(400px,calc(100dvh - 180px));position:absolute;bottom:max(31px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 24px);display:flex;flex-direction:column;align-items:center;pointer-events:auto}
    #inventory-toggle{width:120px;height:18px;flex:none;padding:0;margin:0 0 5px;background:transparent;border:0;border-radius:0;cursor:pointer;touch-action:manipulation}
    #inventory-toggle img{width:120px;height:18px;display:block;pointer-events:none}
    #inventory-toggle:focus-visible{outline:2px solid #f5f500;outline-offset:2px}
    #classic-backpack{box-sizing:border-box;width:min(600px,calc(100vw - 24px));height:0;overflow:hidden;background:#202020;color:#fff;transition:height .25s cubic-bezier(.25,.46,.45,.94)}
    #classic-inventory[data-open=true] #classic-backpack{height:var(--pack-height)}
    #backpack-search-row{height:34px;display:flex;justify-content:flex-end;align-items:center;padding:0 8px;gap:6px;box-sizing:border-box}
    #backpack-search{box-sizing:border-box;width:195px;height:26px;padding:3px 7px;background:#454545;border:1px solid #777;border-radius:0;color:#fff;font:bold 12px Arial,sans-serif}
    #backpack-search::placeholder{color:#ddd}
    #backpack-grid{height:calc(100% - 34px);overflow:auto;display:flex;align-content:flex-start;flex-wrap:wrap;gap:6px;padding:8px;box-sizing:border-box;min-width:0}
    #classic-tools{display:flex;gap:6px;max-width:100%;overflow-x:auto;min-height:54px;background:url('/assets/inventory/loadout.png') center/100% 100% no-repeat}
    #classic-inventory[data-open=true] #classic-tools{min-width:min(600px,calc(100vw - 24px));justify-content:center;background-image:url('/assets/inventory/loadout-open.png')}
    #classic-backpack button[hidden]{display:none}
    #classic-backpack button{position:relative;flex:0 0 54px;width:54px;height:54px;padding:0;border:2px solid transparent;border-radius:0;background:url('/assets/inventory/slot.png') center/100% 100%;color:#fff;font:11px EpikFont,Arial;cursor:pointer}
    #classic-backpack button[aria-pressed=true]{border-color:#f5f500}
    #classic-backpack button img{width:48px;height:42px;object-fit:contain;pointer-events:none;display:block;margin:auto}
    #classic-backpack .tool-name{display:none}#classic-backpack .key{position:absolute;left:2px;bottom:0}
    #classic-inventory[data-dragging=true] #backpack-grid{outline:1px dashed #999;outline-offset:-4px}
    #classic-inventory[data-dragging=true] #classic-tools{outline:1px dashed #999;outline-offset:-2px}
    @media(prefers-reduced-motion:reduce){#classic-backpack{transition:none}}
    #classic-tools button[hidden]{display:none}
    #classic-tools button{position:relative;flex:0 0 54px;width:54px;height:54px;padding:0;background:url('/assets/inventory/slot.png') center/100% 100%;border:2px solid transparent;cursor:pointer;color:white;font:12px EpikFont,Arial,sans-serif;touch-action:manipulation}
    #classic-tools button[aria-pressed=true]{border-color:#f5f500}#classic-tools img{display:block;object-fit:contain;width:48px;height:48px;margin:auto;image-rendering:auto;pointer-events:none}
    #classic-tools .key{position:absolute;top:2px;left:3px;text-shadow:1px 1px #000}#classic-tools .tool-name{display:none}
    #classic-hud[data-touch=true] #classic-tools button{width:64px;height:66px}#classic-hud[data-touch=true] #classic-tools img{width:48px;height:43px}
    @media(max-width:500px),(max-height:500px){#player-list{width:175px;font-size:12px}#classic-tools button{width:60px;height:62px}#classic-tools img{width:45px;height:42px}#classic-tools .tool-name{font-size:10px}#classic-health{font-size:14px}}
    @media(max-width:500px) and (min-height:501px){#classic-hud[data-touch=true] #classic-inventory{bottom:160px;--pack-height:min(400px,calc(100dvh - 290px))}}
    @media(min-width:501px) and (min-height:501px){#classic-hud[data-touch=true] #classic-inventory{bottom:36px;--pack-height:min(400px,calc(100dvh - 210px))}}
  `;
  document.head.append(style);
  const root=document.createElement('div');root.id='classic-hud';
  root.dataset.touch=String(navigator.maxTouchPoints>0||matchMedia('(any-pointer:coarse)').matches);
  // Roblox's November 2014 HealthScript: original 7/156/7 image slices,
  // 170 x 15 pixels, bottom center. Asset provenance: assets/health-2014/sources.json.
  const healthSlices=prefix=>`<image ${prefix?'id="'+prefix+'-center" ':''}href="/assets/health-2014/Health-BKG-Center.png" x="7" y="0" width="156" height="15" preserveAspectRatio="none"/><image href="/assets/health-2014/Health-BKG-Left-Cap.png" x="0" y="0" width="7" height="15" preserveAspectRatio="none"/><image ${prefix?'id="'+prefix+'-right" ':''}href="/assets/health-2014/Health-BKG-Right-Cap.png" x="163" y="0" width="7" height="15" preserveAspectRatio="none"/>`;
  const healthBar=`<div id="health-track" aria-hidden="true"><svg viewBox="0 0 170 15">${healthSlices('')}</svg><div id="health-fill"><svg viewBox="0 0 170 15"><defs><filter id="health-tint" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR id="health-red" type="linear" slope="0.2"/><feFuncG id="health-green" type="linear" slope="1"/><feFuncB type="linear" slope="0.2"/></feComponentTransfer></filter></defs><g filter="url(#health-tint)">${healthSlices('health')}</g></svg></div></div>`;
  root.innerHTML=`<section id="player-list" aria-label="Players"><table><thead><tr><th>Player List</th><th>KOs</th><th>WOs</th></tr></thead><tbody></tbody></table></section><div id="classic-health" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">${healthBar}</div><section id="classic-inventory" aria-label="Inventory" data-open="false"><button id="inventory-toggle" type="button" aria-controls="classic-backpack" aria-expanded="false" aria-label="Open backpack" title="Open backpack (backtick)"><img alt="" src="/assets/inventory/expand.png"></button><section id="classic-backpack" aria-label="Backpack" aria-hidden="true" inert><div id="backpack-search-row"><input id="backpack-search" type="search" placeholder="Search..." aria-label="Search tools" autocomplete="off"></div><div id="backpack-grid" aria-label="Stored tools"></div></section><nav id="classic-tools" aria-label="Tools"></nav></section>`;
  document.body.append(root);
  const tools=root.querySelector('#classic-tools'),rows=root.querySelector('tbody'),health=root.querySelector('#classic-health'),fill=root.querySelector('#health-fill');
  const healthCenter=root.querySelector('#health-center'),healthRight=root.querySelector('#health-right'),healthRed=root.querySelector('#health-red'),healthGreen=root.querySelector('#health-green');
  const names=customTools?customTools.map(t=>t.name):['Rocket','Sword','Slingshot','Superball','Timebomb','Paintball','Trowel','Delete','Grab','Copy','Boombox','EpikCola'],icons=customTools?customTools.map(t=>t.icon):['Rocket.png','Sword128.png','Slingshot.png','Superball.png','Bomb.png','PaintballIcon.png','Wall.png','Hammer.png','GameTool.png','Clone.png','/assets/boombox/BoomboxIcon.png','/assets/epikcola/icon.png?v=2'];
  let selection=0,dead=false;
  const inventory=root.querySelector('#classic-inventory'),toggle=root.querySelector('#inventory-toggle'),backpack=root.querySelector('#classic-backpack'),grid=root.querySelector('#backpack-grid'),search=root.querySelector('#backpack-search');
  const buttons=new Map(),hotbarOrder=allowedTools.slice(0,10);
  let backpackOpen=false,dragged=0;
  function setBackpack(open){
    backpackOpen=open;resetInput();
    if(open&&document.pointerLockElement)document.exitPointerLock?.();
    inventory.dataset.open=String(open);backpack.inert=!open;
    backpack.setAttribute('aria-hidden',String(!open));toggle.setAttribute('aria-expanded',String(open));
    const label=open?'Minimize backpack':'Open backpack';toggle.setAttribute('aria-label',label);toggle.title=label+' (backtick)';
    toggle.firstElementChild.src='/assets/inventory/'+(open?'collapse':'expand')+'.png';
    if(!open){search.value='';filterTools();if(backpack.contains(document.activeElement))toggle.focus();}
  }
  function filterTools(){
    const query=search.value.trim().toLowerCase();
    for(const [slot,b] of buttons)b.hidden=!allowedTools.includes(slot)||(b.parentElement===grid&&!names[slot-1].toLowerCase().includes(query));
  }
  function arrange(){
    for(const slot of hotbarOrder){const b=buttons.get(slot);if(b)tools.append(b);}
    for(const [slot,b] of buttons)if(!hotbarOrder.includes(slot))grid.append(b);
    filterTools();
  }
  toggle.addEventListener('pointerdown',e=>e.stopPropagation());
  toggle.addEventListener('click',e=>{e.stopPropagation();setBackpack(!backpackOpen);});
  search.addEventListener('input',filterTools);
  for(const destination of [grid,tools]){
    destination.addEventListener('dragover',e=>{if(dragged&&backpackOpen){e.preventDefault();e.dataTransfer.dropEffect='move';}});
    destination.addEventListener('drop',e=>{
      if(!dragged||!backpackOpen||!allowedTools.includes(dragged))return;e.preventDefault();
      const old=hotbarOrder.indexOf(dragged);
      if(destination===grid){if(old!==-1)hotbarOrder.splice(old,1);}
      else {
        if(old===-1&&hotbarOrder.length>=10)return;
        if(old!==-1)hotbarOrder.splice(old,1);
        const target=Number(e.target.closest('button[data-slot]')?.dataset.slot),at=hotbarOrder.indexOf(target);
        hotbarOrder.splice(at===-1?hotbarOrder.length:at,0,dragged);
      }
      arrange();
    });
  }
  function choose(slot){if(dead||!allowedTools.includes(slot))return;selection=selection===slot?0:slot;equip(selection);paint();}
  names.forEach((name,i)=>{
    if(!allowedTools.includes(i+1)&&i+1!==EPIKCOLA_SLOT)return;
    const b=document.createElement('button');b.type='button';b.dataset.slot=String(i+1);b.hidden=!allowedTools.includes(i+1);b.title=name;b.draggable=true;b.setAttribute('aria-label','Equip '+name);b.setAttribute('aria-pressed','false');
    b.innerHTML=`<img alt="" src="${icons[i].startsWith('/')?icons[i]:'/assets/2008/'+icons[i]}"><span class="tool-name">${name}</span><span class="key">${i===11?'C':i===10?'B':(i+1)%10}</span>`;
    let lastTouch=-Infinity;
    b.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      if(e.pointerType==='touch'||e.pointerType==='pen'){
        e.preventDefault();lastTouch=performance.now();choose(i+1);
      }
    });
    b.addEventListener('click',e=>{if(e.detail===0||performance.now()-lastTouch>700)choose(i+1);});buttons.set(i+1,b);
    b.addEventListener('dragstart',e=>{
      if(!backpackOpen){e.preventDefault();return;}dragged=i+1;resetInput();inventory.dataset.dragging='true';e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i+1));
    });
    b.addEventListener('dragend',()=>{dragged=0;delete inventory.dataset.dragging;});
  });
  arrange();
  function paint(){[...buttons.values()].forEach(b=>{b.setAttribute('aria-pressed',String(selection===Number(b.dataset.slot)));b.disabled=dead;});}
  function onKey(e){
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    if(e.key==='Escape'&&backpackOpen){e.preventDefault();setBackpack(false);return;}
    if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.target.isContentEditable)return;
    if(e.code==='Backquote'){e.preventDefault();setBackpack(!backpackOpen);return;}
    const lower=e.key.toLowerCase(),key=e.key==='0'?10:lower==='b'?11:lower==='c'?EPIKCOLA_SLOT:Number(e.key);
    if(allowedTools.includes(key)){e.preventDefault();choose(key);}
  }
  addEventListener('keydown',onKey);
  let lastRoster='';
  return {
    get slot(){return selection;},
    select(slot){selection=allowedTools.includes(slot)?slot:0;paint();},
    status(own){
      if(!own)return;
      if(!customTools&&typeof own.epikColaAllowed==='boolean'&&own.epikColaAllowed!==allowedTools.includes(EPIKCOLA_SLOT)){
        allowedTools=allowedTools.filter(slot=>slot!==EPIKCOLA_SLOT);
        if(own.epikColaAllowed){
          allowedTools.push(EPIKCOLA_SLOT);
          if(hotbarOrder.length<10&&!hotbarOrder.includes(EPIKCOLA_SLOT))hotbarOrder.push(EPIKCOLA_SLOT);
        }else{
          const index=hotbarOrder.indexOf(EPIKCOLA_SLOT);if(index!==-1)hotbarOrder.splice(index,1);
        }
        arrange();
      }
      dead=!!own.dead;if(dead&&backpackOpen)setBackpack(false);if(!customTools)selection=own.equipped??selection;paint();
      const max=own.maxHealth??100,amount=own.health??100,ratio=amount/max;
      const indeterminate=Number.isNaN(ratio),fraction=indeterminate?1:Math.max(0,Math.min(1,ratio)),width=Math.round(170*fraction);
      const accessibleMax=Number.isFinite(max)&&max>0?max:100;
      health.setAttribute('aria-valuenow',String(Math.round(fraction*accessibleMax)));health.setAttribute('aria-valuemax',String(accessibleMax));
      // The 2014 script updates immediately and clips the left cap at very low health.
      fill.style.width=width+'px';
      healthCenter.setAttribute('visibility',width<7?'hidden':'visible');
      healthCenter.setAttribute('width',String(Math.max(0,width-(width<15?7:14))));
      healthRight.setAttribute('visibility',width<15?'hidden':'visible');
      healthRight.setAttribute('x',String(width-7));
      healthRed.setAttribute('slope',indeterminate||ratio<=.25?'1':'0.2');
      healthGreen.setAttribute('slope',indeterminate||ratio>.25?'1':'0.2');
    },
    players(players){
      const roster=players.map(p=>[p.id,p.name,p.kos||0,p.wipeouts||0,p.nameColor||playerColor(p.name)]);const key=JSON.stringify(roster);if(key===lastRoster)return;lastRoster=key;
      rows.replaceChildren();
      for(const [id,name,kos,wos,color] of roster){
        const tr=document.createElement('tr');for(const text of [name,kos,wos]){const td=document.createElement('td');td.textContent=String(text);tr.append(td);}
        const cell=tr.firstChild;cell.style.color=color;const badge=badgeFor(name),role=roleFor(name),coOwner=role?.label==='Co-owner';
        if(badge||coOwner){
          const box=document.createElement('div');box.className='player-cell';const label=document.createElement('span');label.className='player-name';label.textContent=name;box.append(label);
          if(coOwner){const tag=document.createElement('span');tag.textContent=' [Co-owner]';tag.style.cssText='color:'+role.color+';font-size:10px;white-space:nowrap;flex:none;margin-left:3px';box.append(tag);}
          if(badge){const icon=document.createElement('img');icon.className='player-badge';icon.src=badge.src;icon.alt='';icon.title=badge.title;box.append(icon);}
          cell.replaceChildren(box);
        }
        rows.append(tr);
      }
    },
    destroy(){removeEventListener('keydown',onKey);root.remove();style.remove();}
  };
}
