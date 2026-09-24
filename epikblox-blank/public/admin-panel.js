const CSS=`
#admin-toggle,#admin-panel{font:14px Arial,sans-serif;color:#111;box-sizing:border-box}
#admin-toggle{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:20;padding:8px 14px;background:#eee;border:2px solid #333;cursor:pointer}
#admin-panel{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:calc(max(12px,env(safe-area-inset-bottom)) + 44px);z-index:20;width:min(310px,calc(100vw - 24px));max-height:calc(100dvh - 90px);overflow:auto;padding:10px;background:#eeef;border:2px solid #333}
#admin-panel[hidden]{display:none}
#admin-panel header{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
#admin-panel h2{margin:0;font-size:16px}
#admin-panel button{padding:6px 10px;background:#fff;border:2px solid #333;color:#111;font:13px Arial,sans-serif;cursor:pointer}
#admin-panel button:disabled{opacity:.45;cursor:default}
#admin-panel button[aria-pressed=true]{background:#f5f500}
#admin-panel section{margin-top:10px}
#admin-panel h3{margin:0 0 4px;font-size:13px}
#admin-panel .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
#admin-players{display:flex;flex-direction:column;gap:3px;max-height:150px;overflow:auto}
#admin-players button{text-align:left}
#admin-panel input{width:80px;padding:5px;border:2px solid #333;font:13px Arial,sans-serif}
#admin-panel small{display:block;margin-top:4px;color:#333}
#admin-status{min-height:1.2em;margin:10px 0 0;font-size:13px}
#admin-status[data-ok=false]{color:#a00}
`;

const SHIFT_KEYS=new Set(['ShiftLeft','ShiftRight']);
const isTyping=event=>/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)||event.target.isContentEditable;
const gameLabel=id=>String(id).replace(/-/g,' ');

function make(tag,props={},...children) {
  const node=document.createElement(tag);
  Object.assign(node,props);
  node.append(...children);
  return node;
}

export function createAdminPanel({send}) {
  const keys={up:false,down:false};
  let roster=[],selected=null,open=false,timer=0,flying=false;

  const style=make('style',{textContent:CSS});
  document.head.append(style);

  function pressable(label,onClick,props={}) {
    const node=make('button',{type:'button',textContent:label,...props});
    node.addEventListener('mousedown',event=>event.preventDefault());
    node.addEventListener('click',event=>{onClick(event);event.currentTarget.blur();});
    return node;
  }

  const status=make('p',{id:'admin-status'});
  status.setAttribute('role','status');
  const setStatus=(message,ok=true)=>{status.textContent=message;status.dataset.ok=String(ok);};

  const flyButton=pressable('Fly: off',()=>send({op:'fly'}));
  const list=make('div',{id:'admin-players'});
  const scale=make('input',{type:'number',min:'1',max:'10',step:'0.05',value:'1'});
  scale.setAttribute('aria-label','Cooldown multiplier');

  const self=()=>roster.find(entry=>entry.self)||null;
  const target=()=>roster.find(entry=>entry.id===selected&&!entry.self)||null;
  const sameGame=()=>{const mine=self(),chosen=target();return !!mine&&!!chosen&&mine.game===chosen.game;};

  function needTarget() {
    if(target())return true;
    setStatus('Pick a player first.',false);
    return false;
  }

  function act(op) {
    if(needTarget())send({op,target:selected});
  }

  function readScale() {
    const value=Number(scale.value);
    if(scale.value.trim()===''||!Number.isFinite(value)||value<1||value>10) {
      setStatus('Use a multiplier from 1 to 10.',false);
      return null;
    }
    return value;
  }

  function setCooldown(everyone) {
    const value=readScale();
    if(value===null)return;
    if(everyone)send({op:'cooldown',all:true,scale:value});
    else if(needTarget())send({op:'cooldown',target:selected,scale:value});
  }

  const actions=[
    pressable('Teleport to',()=>act('tp')),
    pressable('Bring',()=>act('bring')),
    pressable('Fling',()=>act('fling')),
    pressable('KILL.',()=>act('kill'))
  ];

  const presets=[1,2,4,8].map(value=>pressable(value+'x',()=>{scale.value=String(value);}));

  const panel=make('section',{id:'admin-panel',hidden:true},
    make('header',{},make('h2',{textContent:'Admin'}),pressable('Close',()=>toggle(false))),
    make('div',{className:'row'},flyButton),
    make('small',{textContent:'Flying: Space goes up, Shift goes down.'}),
    make('section',{},make('h3',{textContent:'Player'}),list),
    make('section',{},make('h3',{textContent:'Move'}),make('div',{className:'row'},...actions),
      make('small',{textContent:'Teleport, bring and fling work on players in your game.'})),
    make('section',{},make('h3',{textContent:'Cooldown multiplier'}),
      make('div',{className:'row'},scale,...presets),
      make('div',{className:'row'},
        pressable('Set for player',()=>setCooldown(false)),
        pressable('Set for everyone',()=>setCooldown(true))),
      make('small',{textContent:'Works in every game. 1 resets, 2 is twice as slow.'})),
    status);

  const toggleButton=pressable('Admin',()=>toggle(),{title:'Admin (F2)'});
  toggleButton.id='admin-toggle';
  document.body.append(toggleButton,panel);

  function render() {
    const others=roster.filter(entry=>!entry.self);
    if(!others.some(entry=>entry.id===selected))selected=null;
    if(!others.length) {
      list.replaceChildren(make('small',{textContent:'No other players are connected.'}));
    } else {
      list.replaceChildren(...others.map(entry=>{
        const label=entry.name+' - '+gameLabel(entry.game)+(entry.cooldown!==1?' - '+entry.cooldown+'x cooldown':'');
        const row=pressable(label,()=>{selected=entry.id;render();});
        row.setAttribute('aria-pressed',String(entry.id===selected));
        return row;
      }));
    }
    const local=sameGame();
    for(const action of actions)action.disabled=!local;
  }

  function refresh() {
    send({op:'roster'});
  }

  function toggle(force) {
    open=typeof force==='boolean'?force:!open;
    panel.hidden=!open;
    clearInterval(timer);
    timer=0;
    if(open) {
      refresh();
      timer=setInterval(refresh,2000);
    }
  }

  function onKeyDown(event) {
    if(isTyping(event))return;
    if(event.code==='F2'&&!event.repeat) {
      event.preventDefault();
      toggle();
    } else if(event.code==='Space') {
      keys.up=true;
    } else if(SHIFT_KEYS.has(event.code)) {
      keys.down=true;
    }
  }

  function onKeyUp(event) {
    if(event.code==='Space')keys.up=false;
    else if(SHIFT_KEYS.has(event.code))keys.down=false;
  }

  function releaseKeys() {
    keys.up=false;
    keys.down=false;
  }

  addEventListener('keydown',onKeyDown);
  addEventListener('keyup',onKeyUp);
  addEventListener('blur',releaseKeys);

  return {
    keys,
    message(data) {
      if(data.op==='roster'&&Array.isArray(data.players)) {
        roster=data.players;
        render();
      } else if(data.op==='result') {
        setStatus(String(data.message||''),data.ok===true);
        if(open)refresh();
      }
    },
    flying(value) {
      if(flying===(value===true))return;
      flying=value===true;
      flyButton.textContent='Fly: '+(flying?'on':'off');
      flyButton.setAttribute('aria-pressed',String(flying));
    },
    destroy() {
      clearInterval(timer);
      removeEventListener('keydown',onKeyDown);
      removeEventListener('keyup',onKeyUp);
      removeEventListener('blur',releaseKeys);
      toggleButton.remove();
      panel.remove();
      style.remove();
    }
  };
}
