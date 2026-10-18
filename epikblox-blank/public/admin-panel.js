import {SKY_PRESETS} from './ambience.js?v=1';

const CSS=`
#admin-panel{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:calc(max(12px,env(safe-area-inset-bottom)) + 44px);z-index:20;width:min(330px,calc(100vw - 24px));max-height:calc(100dvh - 90px);overflow:auto;box-sizing:border-box;background:#fff;border:1px solid #68437c;border-top:4px solid #ffa12e;color:#291637;font:12px/1.5 Verdana,Arial,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.45)}
#admin-panel[hidden]{display:none}
#admin-panel header{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;background:#542178;color:#fff}
#admin-panel h2{margin:0;font:bold 14px/1.4 Verdana,Arial,sans-serif}
#admin-panel .admin-main{padding:10px}
#admin-panel details{border:1px solid #a6b5c6;margin-top:8px;background:#fff}
#admin-panel [inert]{opacity:.45}
#admin-panel .admin-lock{margin-bottom:8px;padding:8px 10px;border:1px solid #ad7ebc;background:#fff5e9;color:#49245f}
#admin-panel .admin-lock[hidden]{display:none}
#admin-panel .admin-top{display:grid;gap:6px}
#admin-panel summary{cursor:pointer;padding:7px 10px;background:#7b2cbf;color:#fff;font:bold 12px/1.4 Verdana,Arial,sans-serif}
#admin-panel summary:hover{background:#6e259f}
#admin-panel .admin-body{display:grid;gap:8px;padding:10px}
#admin-panel .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
#admin-panel .field{display:grid;gap:4px}
#admin-panel label,#admin-panel h3{margin:0;font:bold 11px/1.4 Verdana,Arial,sans-serif;color:#512573}
#admin-panel button{min-height:30px;padding:5px 10px;background:#fff;border:1px solid #8c9cae;border-radius:0;color:#291637;font:bold 11px/1.3 Verdana,Arial,sans-serif;cursor:pointer}
#admin-panel button:hover{background:#fff1df}
#admin-panel button:disabled{opacity:.45;cursor:default}
#admin-panel button[aria-pressed=true]{background:#f5da77;border-color:#a5842e;color:#4e3d13}
#admin-panel .btn-blue{background:#6e259f;border-color:#461762;color:#fff}
#admin-panel .btn-blue:hover{background:#561d7c}
#admin-panel .btn-red{background:#ad3939;border-color:#872929;color:#fff}
#admin-panel .btn-red:hover{background:#902c2c}
#admin-players{display:flex;flex-direction:column;gap:3px;max-height:140px;overflow:auto}
#admin-players button{text-align:left}
#admin-panel input[type=number],#admin-panel select{box-sizing:border-box;padding:6px;border:1px solid #8c9cae;border-radius:0;background:#fff;color:#291637;font:12px Arial,sans-serif}
#admin-panel input[type=number]{width:74px}
#admin-panel select{width:100%}
#admin-panel input[type=range]{flex:1;min-width:110px;accent-color:#7b2cbf}
#admin-panel input[type=color]{width:42px;height:30px;padding:0;border:1px solid #8c9cae;border-radius:0;background:#fff;cursor:pointer}
#admin-panel output{min-width:46px;font-weight:bold;color:#542178}
#admin-panel small{display:block;color:#5b5263;font-size:11px;line-height:1.5}
#admin-status{margin:8px 0 0;padding:8px 10px;border:1px solid #ad7ebc;background:#fff5e9;color:#49245f;font-size:12px}
#admin-status:empty{display:none}
#admin-status[data-ok=false]{border-color:#d99595;background:#fff0f0;color:#902929}
#admin-status[data-ok=true]{border-color:#94bd8e;background:#f0f8ea;color:#315d2c}
`;

const SHIFT_KEYS=new Set(['ShiftLeft','ShiftRight']);
const isTyping=event=>/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)||event.target.isContentEditable;
const gameLabel=id=>String(id).replace(/-/g,' ');

function formatHour(hour) {
  const whole=Math.floor(hour);
  const minutes=Math.round((hour-whole)*60);
  return String(whole).padStart(2,'0')+':'+String(minutes).padStart(2,'0');
}

function make(tag,props={},...children) {
  const node=document.createElement(tag);
  Object.assign(node,props);
  node.append(...children);
  return node;
}

function group(title,opened,...children) {
  return make('details',{open:opened},
    make('summary',{textContent:title}),
    make('div',{className:'admin-body'},...children));
}

export function createAdminPanel({send:rawSend,ambience,serverAdmin=false}) {
  const keys={up:false,down:false};
  let roster=[],selected=null,open=false,timer=0,flying=false,hasServerAdmin=serverAdmin===true;
  const send=message=>{if(hasServerAdmin)rawSend(message);};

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
    pressable('KILL.',()=>act('kill'),{className:'btn-red'})
  ];

  const presets=[1,2,4,8].map(value=>pressable(value+'x',()=>{scale.value=String(value);}));

  const fogToggle=pressable('Fog: off',()=>applyFog({enabled:!ambience.state.fog.enabled}));
  const fogColor=make('input',{type:'color',value:ambience.state.fog.color});
  fogColor.setAttribute('aria-label','Fog color');
  const fogNear=make('input',{type:'number',min:'0',max:'5000',step:'5',value:String(ambience.state.fog.near)});
  fogNear.setAttribute('aria-label','Fog start distance');
  const fogFar=make('input',{type:'number',min:'1',max:'10000',step:'5',value:String(ambience.state.fog.far)});
  fogFar.setAttribute('aria-label','Fog end distance');

  function applyFog(patch={}) {
    ambience.setFog({
      enabled:ambience.state.fog.enabled,
      color:fogColor.value,
      near:fogNear.value,
      far:fogFar.value,
      ...patch
    });
  }

  fogColor.addEventListener('input',()=>applyFog());
  fogNear.addEventListener('change',()=>applyFog());
  fogFar.addEventListener('change',()=>applyFog());

  const skyButtons=SKY_PRESETS.map(preset=>({preset,button:pressable(preset.label,()=>ambience.setSkyHour(preset.hour))}));
  const hourRange=make('input',{type:'range',min:'0',max:'24',step:'0.25',value:'14'});
  hourRange.setAttribute('aria-label','Time of day');
  const hourLabel=make('output',{textContent:'Auto'});
  const autoTime=pressable('Auto time',()=>ambience.setSkyHour(null));
  const tintInput=make('input',{type:'color',value:ambience.state.sky.tint});
  tintInput.setAttribute('aria-label','Sky tint');
  const tintReset=pressable('Reset tint',()=>ambience.setSkyTint('#ffffff'));

  hourRange.addEventListener('input',()=>ambience.setSkyHour(Number(hourRange.value)));
  tintInput.addEventListener('input',()=>ambience.setSkyTint(tintInput.value));

  const songSelect=make('select');
  songSelect.setAttribute('aria-label','Song');
  const playButton=pressable('Play',()=>{
    if(!songSelect.value||!ambience.playMusic(songSelect.value))setStatus('Pick a song first.',false);
  },{className:'btn-blue'});
  const stopButton=pressable('Stop',()=>ambience.stopMusic());
  const loopButton=pressable('Loop: on',()=>ambience.setLoop(!ambience.state.music.loop));
  const volume=make('input',{type:'range',min:'0',max:'100',step:'5',value:'70'});
  volume.setAttribute('aria-label','Music volume');
  const volumeLabel=make('output',{textContent:'70%'});
  const nowPlaying=make('small',{textContent:'Nothing playing.'});
  const resetAmbience=pressable('Reset atmosphere',()=>ambience.reset(),{className:'btn-red'});

  volume.addEventListener('input',()=>ambience.setVolume(Number(volume.value)/100));

  function fillSongs() {
    const keep=songSelect.value;
    songSelect.replaceChildren(...ambience.songs().map(song=>make('option',{
      value:song.id,
      textContent:song.note?song.title+' - '+song.note:song.title
    })));
    if(keep&&ambience.songs().some(song=>song.id===keep))songSelect.value=keep;
  }

  function syncAtmosphere() {
    const {fog,sky,music}=ambience.state;
    fogToggle.textContent='Fog: '+(fog.enabled?'on':'off');
    fogToggle.setAttribute('aria-pressed',String(fog.enabled));
    fogColor.value=fog.color;
    fogNear.value=String(fog.near);
    fogFar.value=String(fog.far);
    hourLabel.textContent=sky.hour===null?'Auto':formatHour(sky.hour);
    if(sky.hour!==null)hourRange.value=String(sky.hour);
    autoTime.setAttribute('aria-pressed',String(sky.hour===null));
    for(const {preset,button} of skyButtons)button.setAttribute('aria-pressed',String(sky.hour===preset.hour));
    tintInput.value=sky.tint;
    stopButton.disabled=!music.song;
    loopButton.textContent='Loop: '+(music.loop?'on':'off');
    loopButton.setAttribute('aria-pressed',String(music.loop));
    volume.value=String(Math.round(music.volume*100));
    volumeLabel.textContent=Math.round(music.volume*100)+'%';
    const playing=music.song?ambience.songs().find(song=>song.id===music.song):null;
    nowPlaying.textContent=music.failed?'That song could not be played.':playing?'Now playing: '+playing.title:'Nothing playing.';
  }

  const unsubscribe=ambience.subscribe(syncAtmosphere);

  const lockNote=make('small',{className:'admin-lock',textContent:'Server tools are locked: this account has no admin rights on the game server.',hidden:hasServerAdmin});
  const topGroup=make('div',{className:'admin-top'},
    make('div',{className:'row'},flyButton),
    make('small',{textContent:'Flying: Space goes up, Shift goes down.'}));
  const playersGroup=group('Players',true,
    list,
    make('div',{className:'row'},...actions),
    make('small',{textContent:'Teleport, bring, fling and kill work on players in your game.'}));
  const atmosphereGroup=group('Atmosphere',true,
    make('div',{className:'field'},
      make('h3',{textContent:'Fog'}),
      make('div',{className:'row'},fogToggle,fogColor),
      make('div',{className:'row'},make('label',{textContent:'Start'}),fogNear,make('label',{textContent:'End'}),fogFar)),
    make('div',{className:'field'},
      make('h3',{textContent:'Sky'}),
      make('div',{className:'row'},...skyButtons.map(entry=>entry.button),autoTime),
      make('div',{className:'row'},hourRange,hourLabel),
      make('div',{className:'row'},make('label',{textContent:'Tint'}),tintInput,tintReset)),
    make('div',{className:'field'},
      make('h3',{textContent:'Music'}),
      songSelect,
      make('div',{className:'row'},playButton,stopButton,loopButton),
      make('div',{className:'row'},make('label',{textContent:'Volume'}),volume,volumeLabel),
      nowPlaying),
    make('div',{className:'row'},resetAmbience),
    make('small',{textContent:'Atmosphere changes apply to your own client in this game only and clear when you leave.'}));
  const cooldownGroup=group('Cooldown multiplier',false,
    make('div',{className:'row'},scale,...presets),
    make('div',{className:'row'},
      pressable('Set for player',()=>setCooldown(false)),
      pressable('Set for everyone',()=>setCooldown(true))),
    make('small',{textContent:'Works in every game. 1 resets, 2 is twice as slow.'}));
  const serverParts=[topGroup,playersGroup,cooldownGroup];

  const panel=make('section',{id:'admin-panel',hidden:true},
    make('header',{},make('h2',{textContent:'Admin Panel'}),pressable('Close',()=>toggle(false))),
    make('div',{className:'admin-main'},lockNote,topGroup,playersGroup,atmosphereGroup,cooldownGroup,status));

  function applyServerAccess() {
    lockNote.hidden=hasServerAdmin;
    for(const part of serverParts)part.inert=!hasServerAdmin;
    if(!hasServerAdmin) {
      clearInterval(timer);
      timer=0;
    } else if(open&&!timer) {
      refresh();
      timer=setInterval(refresh,2000);
    }
  }

  panel.addEventListener('change',event=>{
    if(event.target.matches?.('input,select'))event.target.blur();
  });

  document.body.append(panel);
  fillSongs();
  syncAtmosphere();
  applyServerAccess();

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
      fillSongs();
      if(hasServerAdmin) {
        refresh();
        timer=setInterval(refresh,2000);
      }
    }
  }

  function onKeyDown(event) {
    if(isTyping(event))return;
    if(event.code==='F2'&&!event.repeat) {
      event.preventDefault();
      toggle();
    } else if(event.code==='Space'&&hasServerAdmin) {
      keys.up=true;
    } else if(SHIFT_KEYS.has(event.code)&&hasServerAdmin) {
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
    setServerAdmin(value) {
      if(hasServerAdmin===(value===true))return;
      hasServerAdmin=value===true;
      applyServerAccess();
    },
    flying(value) {
      if(flying===(value===true))return;
      flying=value===true;
      flyButton.textContent='Fly: '+(flying?'on':'off');
      flyButton.setAttribute('aria-pressed',String(flying));
    },
    destroy() {
      clearInterval(timer);
      unsubscribe();
      removeEventListener('keydown',onKeyDown);
      removeEventListener('keyup',onKeyUp);
      removeEventListener('blur',releaseKeys);
      panel.remove();
      style.remove();
    }
  };
}
