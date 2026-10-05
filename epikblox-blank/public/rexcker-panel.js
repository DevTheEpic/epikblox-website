import {PANEL_SONGS} from './panel-songs.js?v=1';

const CSS=`
#rx-toggle,#rx-panel{box-sizing:border-box;font:12px Arial,sans-serif;color:#fff}
#rx-panel[data-theme=dark]{--rx:#1e6bff;--rx-bright:#5aa2ff;--rx-fill:#001a4d;--rx-glow:none}
#rx-panel[data-theme=neon]{--rx:#00c8ff;--rx-bright:#7fe3ff;--rx-fill:#002a40;--rx-glow:0 0 8px #00c8ff}
#rx-toggle{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:20;padding:8px 14px;background:#000;border:2px solid #1e6bff;cursor:pointer;font-weight:bold}
#rx-panel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:20;width:min(780px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;display:grid;grid-template-columns:1fr 1fr;background:#000;border:2px solid var(--rx);box-shadow:var(--rx-glow)}
#rx-panel [hidden],#rx-toggle[hidden]{display:none!important}
#rx-panel[hidden]{display:none!important}
#rx-panel .rx-pane{border:1px solid var(--rx);min-width:0;display:flex;flex-direction:column}
#rx-panel header{display:grid;grid-template-columns:34px 1fr 34px;align-items:center;border-bottom:1px solid var(--rx);background:#000}
#rx-panel header span{text-align:center;font-size:15px;font-weight:bold;padding:8px 4px;text-shadow:var(--rx-glow)}
#rx-panel button{padding:7px 6px;background:#000;border:1px solid var(--rx);color:#fff;font:bold 11px Arial,sans-serif;cursor:pointer}
#rx-panel button:hover:not(:disabled){background:var(--rx-fill)}
#rx-panel button:disabled{opacity:.35;cursor:default}
#rx-panel button[aria-pressed=true]{background:var(--rx);color:#000}
#rx-panel header button{height:100%;font-size:16px;border-width:0 1px}
#rx-panel .rx-grid{display:grid;grid-template-columns:1fr 1fr;gap:0}
#rx-panel .rx-grid button{border-width:1px;min-height:34px}
#rx-panel .rx-body{display:flex;flex-direction:column;flex:1}
#rx-panel .rx-label{margin:0;padding:5px 6px;border-bottom:1px solid var(--rx);font-size:11px;text-align:center;color:var(--rx-bright)}
#rx-players{display:flex;flex-direction:column;max-height:130px;overflow:auto}
#rx-players button{text-align:left;border-width:0 0 1px}
#rx-players small,#rx-panel .rx-note{display:block;padding:8px;color:#bbb;font-size:11px}
#rx-panel .rx-row{display:flex;gap:0;align-items:stretch;border-bottom:1px solid var(--rx)}
#rx-panel .rx-row button{flex:1}
#rx-panel input{width:70px;padding:5px;background:#000;border:1px solid var(--rx);color:#fff;font:12px Arial,sans-serif}
#rx-log{margin:0;padding:6px;height:230px;overflow:auto;font:11px monospace;white-space:pre-wrap;color:#ddd}
#rx-foot{grid-column:1 / -1;display:grid;grid-template-columns:1fr auto;align-items:center;border:1px solid var(--rx)}
#rx-status{margin:0;padding:8px;min-height:1.4em;font-size:12px}
#rx-status[data-ok=false]{color:var(--rx-bright)}
#rx-foot button{height:100%;padding:8px 22px}
#rx-panic-button{background:#500;border-color:#f33;color:#f33;font-weight:bold}
#rx-panic-button:hover{background:#f33;color:#000}
@media(max-width:560px){#rx-panel{grid-template-columns:1fr}}
`;

const SHIFT_KEYS=new Set(['ShiftLeft','ShiftRight']);
const HOTKEYS={KeyT:'tp',KeyB:'bring',KeyF:'fling',KeyK:'kill'};
const isTyping=event=>/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)||event.target.isContentEditable;
const gameLabel=id=>String(id).replace(/-/g,' ');
const stamp=()=>new Date().toTimeString().slice(0,8);

function make(tag,props={},...children) {
  const node=document.createElement(tag);
  Object.assign(node,props);
  node.append(...children);
  return node;
}

export function createRexckerPanel({send}) {
  const keys={up:false,down:false};
  const settings={theme:'dark',autoRefresh:true,joinLogs:true,commandLogs:true,hotkeys:false};
  const logs=[];
  let roster=[],known=null,selected=null,open=false,timer=0,flying=false;

  const style=make('style',{textContent:CSS});
  document.head.append(style);

  function pressable(label,onClick,props={}) {
    const node=make('button',{type:'button',textContent:label,...props});
    node.addEventListener('mousedown',event=>event.preventDefault());
    node.addEventListener('click',event=>{onClick(event);event.currentTarget.blur();});
    return node;
  }

  const status=make('p',{id:'rx-status'});
  status.setAttribute('role','status');
  const logView=make('pre',{id:'rx-log'});

  function addLog(text) {
    logs.push('['+stamp()+'] '+text);
    if(logs.length>120)logs.shift();
    logView.textContent=logs.join('\n');
    logView.scrollTop=logView.scrollHeight;
  }

  function setStatus(message,ok=true) {
    status.textContent=message;
    status.dataset.ok=String(ok);
  }

  const self=()=>roster.find(entry=>entry.self)||null;
  const target=()=>roster.find(entry=>entry.id===selected&&!entry.self)||null;
  const sameGame=()=>{const mine=self(),chosen=target();return !!mine&&!!chosen&&mine.game===chosen.game;};
  const nearby=()=>{const mine=self();return mine?roster.filter(entry=>!entry.self&&entry.game===mine.game):[];};

  function needTarget() {
    if(target())return true;
    setStatus('Pick a player first.',false);
    return false;
  }

  function act(op) {
    if(needTarget())send({op,target:selected});
  }

  function actAll(op,label) {
    const list=nearby();
    if(!list.length) {
      setStatus('Nobody else is in your game.',false);
      return;
    }
    for(const entry of list)send({op,target:entry.id});
    setStatus(label+' '+list.length+' player'+(list.length===1?'':'s')+'.');
    if(settings.commandLogs)addLog(label+' everyone ('+list.length+')');
  }

  const scale=make('input',{type:'number',min:'1',max:'10',step:'0.05',value:'1'});
  scale.setAttribute('aria-label','Cooldown multiplier');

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

  const flyMe=pressable('Fly: off',()=>send({op:'fly'}));
  const playerButtons=[
    pressable('Teleport',()=>act('tp')),
    pressable('Bring',()=>act('bring')),
    pressable('Fling',()=>act('fling')),
    pressable('Kill',()=>act('kill'))
  ];
  const flyPlayer=pressable('Fly Player',()=>act('fly'));
  const hidePlayer=pressable('Hide Player',()=>act('invisible'));
  const kickPlayer=pressable('Kick Player',()=>act('kick'));
  const list=make('div',{id:'rx-players'});

  const playerPage=make('div',{className:'rx-body'},
    make('p',{className:'rx-label',textContent:'Select a player'}),
    list,
    make('p',{className:'rx-label',textContent:'Player Commands'}),
    make('div',{className:'rx-grid'},...playerButtons,flyPlayer,flyMe,hidePlayer,kickPlayer),
    make('small',{className:'rx-note',textContent:'Teleport, bring, fling and kill work on players in your game. Fly, hide and kick work on anyone connected. Fly: Space up, Shift down.'}));

  const presets=[1,2,4,8].map(value=>pressable(value+'x',()=>{scale.value=String(value);}));
  const groupPage=make('div',{className:'rx-body'},
    make('p',{className:'rx-label',textContent:'Everyone In Your Game'}),
    make('div',{className:'rx-grid'},
      pressable('Kill All',()=>actAll('kill','Killed')),
      pressable('Fling All',()=>actAll('fling','Flung')),
      pressable('Bring All',()=>actAll('bring','Brought')),
      pressable('Refresh Roster',()=>refresh())),
    make('p',{className:'rx-label',textContent:'Cooldown Multiplier'}),
    make('div',{className:'rx-row'},scale,...presets),
    make('div',{className:'rx-row'},
      pressable('Set For Player',()=>setCooldown(false)),
      pressable('Set For Everyone',()=>setCooldown(true))),
    make('small',{className:'rx-note',textContent:'1 resets, 2 is twice as slow. Works in every game.'}));

  const SKIES=[['Default','default'],['Night','#05070f'],['Sunset','#ff7a3d'],['Blood','#5a0000'],['Toxic','#35ff4a'],['Purple','#6a1bff'],['White','#ffffff'],['Black','#000000']];
  const TEXTURES=[['Default','default'],['Da Heckers','daheckers'],['Checker','checker'],['Brick','brick'],['Grid','grid'],['Wood','wood'],['Noise','noise']];
  const skyInput=make('input',{type:'text',maxLength:7,placeholder:'#rrggbb'});
  skyInput.setAttribute('aria-label','Sky colour');

  function applySkyInput() {
    const value=skyInput.value.trim();
    if(!/^#[0-9a-fA-F]{6}$/.test(value)){setStatus('Use a colour like #1e6bff.',false);return;}
    send({op:'sky',color:value.toLowerCase()});
  }

  const discoToggle=pressable('Disco Sky: off',()=>{
    const on=discoToggle.textContent.endsWith('off');
    send({op:'disco',on});
    discoToggle.textContent='Disco Sky: '+(on?'on':'off');
    discoToggle.setAttribute('aria-pressed',String(on));
  });

  const baseplateToggle=pressable('Baseplate: off',()=>{
    const on=baseplateToggle.textContent.endsWith('off');
    send({op:'baseplate',on});
    baseplateToggle.textContent='Baseplate: '+(on?'on':'off');
    baseplateToggle.setAttribute('aria-pressed',String(on));
  });

  const fogColor=make('input',{type:'text',maxLength:7,placeholder:'#rrggbb'});
  fogColor.setAttribute('aria-label','Fog colour');
  const fogAmount=make('input',{type:'number',min:'0',max:'100',step:'1',value:'50'});
  fogAmount.setAttribute('aria-label','Fog amount');

  function applyFog() {
    const color=fogColor.value.trim();
    const density=Number(fogAmount.value);
    if(!/^#[0-9a-fA-F]{6}$/.test(color)){setStatus('Use a colour like #1e6bff.',false);return;}
    if(!Number.isFinite(density)||density<0||density>100){setStatus('Use a fog amount from 0 to 100.',false);return;}
    send({op:'fog',color:color.toLowerCase(),density});
  }

  const fxPage=make('div',{className:'rx-body'},
    make('p',{className:'rx-label',textContent:'Invisibility'}),
    make('div',{className:'rx-grid'},
      pressable('Hide Me',()=>send({op:'invisible',on:true})),
      pressable('Show Me',()=>send({op:'invisible',on:false})),
      pressable('Hide Everyone',()=>send({op:'invisible',all:true,on:true})),
      pressable('Show Everyone',()=>send({op:'invisible',all:true,on:false}))),
    make('p',{className:'rx-label',textContent:'Sky'}),
    make('div',{className:'rx-grid'},...SKIES.map(([label,color])=>pressable(label,()=>send({op:'sky',color}))),discoToggle),
    make('div',{className:'rx-row'},skyInput,pressable('Set Sky',applySkyInput)),
    make('p',{className:'rx-label',textContent:'Fog'}),
    make('div',{className:'rx-row'},fogColor,fogAmount,pressable('Set Fog',applyFog),pressable('Fog Off',()=>send({op:'fog',off:true}))),
    make('p',{className:'rx-label',textContent:'Part Texture'}),
    make('div',{className:'rx-grid'},...TEXTURES.map(([label,name])=>pressable(label,()=>send({op:'texture',name})))),
    make('p',{className:'rx-label',textContent:'Map'}),
    make('div',{className:'rx-row'},baseplateToggle),
    make('div',{className:'rx-row'},pressable('Reset Everything',()=>send({op:'reset'}))),
    make('small',{className:'rx-note',textContent:'Effects apply to everyone in your game, never to other games. Fog amount is 0 (none) to 100 (thickest).'}));

  const songPage=make('div',{className:'rx-body'},
    make('p',{className:'rx-label',textContent:'Play A Song For Everyone'}),
    make('div',{className:'rx-grid'},...PANEL_SONGS.map(song=>pressable(song.title,()=>send({op:'song',song:song.id})))),
    make('div',{className:'rx-row'},pressable('Stop Song',()=>send({op:'song',song:'stop'}))),
    make('small',{className:'rx-note',textContent:'The song loops for everyone in your game and is not played in other games.'}));

  const toggles=[];
  function toggler(label,key,after=()=>{}) {
    const node=pressable('',()=>{
      settings[key]=!settings[key];
      sync();
      after();
    });
    toggles.push(()=>{
      node.textContent=label+': '+(settings[key]?'On':'Off');
      node.setAttribute('aria-pressed',String(settings[key]));
    });
    return node;
  }

  const themeDark=pressable('GUI Theme: Dark',()=>{settings.theme='dark';sync();});
  const themeNeon=pressable('GUI Theme: Neon',()=>{settings.theme='neon';sync();});

  const settingsPage=make('div',{className:'rx-body'},
    make('div',{className:'rx-grid'},
      themeDark,
      themeNeon,
      toggler('Auto Refresh','autoRefresh',()=>schedule()),
      toggler('Join Logs','joinLogs'),
      toggler('Command Logs','commandLogs'),
      toggler('Command Hotkeys','hotkeys'),
      pressable('Refresh Now',()=>refresh()),
      pressable('Reset Cooldowns',()=>send({op:'cooldown',all:true,scale:1})),
      pressable('Clear Logs',()=>{logs.length=0;logView.textContent='';setStatus('Logs cleared.');})),
    make('small',{className:'rx-note',textContent:'Hotkeys: Alt+T teleport, Alt+B bring, Alt+F fling, Alt+K kill, Alt+G fly. F2 opens and closes this panel.'}));

  const logPage=make('div',{className:'rx-body'},
    make('p',{className:'rx-label',textContent:'Join And Command Logs'}),
    logView);

  function pane(titles,bodies) {
    let index=0;
    const title=make('span');
    const show=()=>{
      title.textContent=titles[index];
      bodies.forEach((body,position)=>{body.hidden=position!==index;});
    };
    const step=direction=>{index=(index+direction+bodies.length)%bodies.length;show();};
    show();
    return make('div',{className:'rx-pane'},
      make('header',{},pressable('<',()=>step(-1)),title,pressable('>',()=>step(1))),
      ...bodies);
  }

  const panicButton=pressable('PANIC',()=>{send({op:'panic'});addLog('PANIC triggered');},{id:'rx-panic-button'});

  const panel=make('section',{id:'rx-panel',hidden:true},
    pane(["Da_Heckers' panel",'Group Commands','World Effects','Song'],[playerPage,groupPage,fxPage,songPage]),
    pane(['Settings','Logs'],[settingsPage,logPage]),
    make('div',{id:'rx-foot'},status,panicButton,pressable('Close',()=>toggle(false))));

  const toggleButton=pressable("Da_Heckers' panel",()=>toggle(),{title:"Da_Heckers' panel (F2)"});
  toggleButton.id='rx-toggle';
  document.body.append(toggleButton,panel);

  function sync() {
    panel.dataset.theme=settings.theme;
    themeDark.setAttribute('aria-pressed',String(settings.theme==='dark'));
    themeNeon.setAttribute('aria-pressed',String(settings.theme==='neon'));
    for(const update of toggles)update();
  }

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
    for(const button of playerButtons)button.disabled=!local;
    flyPlayer.disabled=!target();
    hidePlayer.disabled=!target();
    kickPlayer.disabled=!target();
  }

  function trackJoins() {
    const current=new Map(roster.map(entry=>[entry.id,entry.name]));
    if(known&&settings.joinLogs) {
      for(const [id,name] of current)if(!known.has(id)&&id!==self()?.id)addLog(name+' joined');
      for(const [id,name] of known)if(!current.has(id))addLog(name+' left');
    }
    known=current;
  }

  function refresh() {
    send({op:'roster'});
  }

  function schedule() {
    clearInterval(timer);
    timer=0;
    if(open&&settings.autoRefresh)timer=setInterval(refresh,2000);
  }

  function toggle(force) {
    open=typeof force==='boolean'?force:!open;
    panel.hidden=!open;
    schedule();
    if(open)refresh();
  }

  function runHotkey(op) {
    if(op==='fly'){send({op:'fly'});return;}
    if(!sameGame()){setStatus('Pick a player in your game first.',false);return;}
    act(op);
  }

  function onKeyDown(event) {
    if(isTyping(event))return;
    if(event.code==='F2'&&!event.repeat) {
      event.preventDefault();
      toggle();
    } else if(settings.hotkeys&&event.altKey&&!event.repeat&&(HOTKEYS[event.code]||event.code==='KeyG')) {
      event.preventDefault();
      runHotkey(event.code==='KeyG'?'fly':HOTKEYS[event.code]);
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
  sync();

  return {
    keys,
    message(data) {
      if(data.op==='roster'&&Array.isArray(data.players)) {
        roster=data.players;
        trackJoins();
        render();
      } else if(data.op==='result') {
        const text=String(data.message||'');
        setStatus(text,data.ok===true);
        if(settings.commandLogs&&text)addLog(text);
        if(open)refresh();
      }
    },
    flying(value) {
      if(flying===(value===true))return;
      flying=value===true;
      flyMe.textContent='Fly: '+(flying?'on':'off');
      flyMe.setAttribute('aria-pressed',String(flying));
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
