// Browser translation of Roblox/Core-Scripts cad3a477 (2017-08-07).
// Original authors and untouched Lua are retained under reference/roblox-2017.
// Topbar.lua: HealthbarColorTransferFunction, CreateUnreadMessagesNotifier;
// ChatSettings.lua / ChatWindow.lua: fade timing; Help.lua: keyboard groups.
// Instances and signals are translated to DOM nodes and MutationObservers.
import {CORE_UI_2017 as source} from './core-ui-2017-source.js';
export {source};
export const asset=name=>'/assets/ui-2017/'+name;

// Topbar.lua's Shepard interpolation, including exact sample-point handling.
export function healthColorTransfer(percent){
 const t=source.topbar,samples=[[.1,t.HEALTH_RED_COLOR],[.5,t.HEALTH_YELLOW_COLOR],[.8,t.HEALTH_GREEN_COLOR]];
 if(percent<.1)return samples[0][1];if(percent>.8)return samples[2][1];
 let numerator=[0,0,0],denominator=0;
 for(const [point,color] of samples){const distance=percent-point;if(distance===0)return color;const weight=1/(distance*distance);numerator=numerator.map((n,i)=>n+weight*color[i]);denominator+=weight;}
 return numerator.map(n=>Math.round(n/denominator));
}

export function bindHealth(root){
 const health=root.querySelector('#classic-health'),fill=root.querySelector('#health-fill');if(!health||!fill)return ()=>{};
 const update=()=>{const max=Number(health.getAttribute('aria-valuemax')),value=Number(health.getAttribute('aria-valuenow')),percent=max>0?Math.min(1,Math.max(0,value/max)):0;
  health.dataset.full=String(percent===1);health.setAttribute('aria-valuetext',value+' of '+max+' health');fill.style.width=(percent*100)+'%';fill.style.backgroundColor='rgb('+healthColorTransfer(percent).join(',')+')';};
 const observer=new root.ownerDocument.defaultView.MutationObserver(update);observer.observe(health,{attributes:true,attributeFilter:['aria-valuenow','aria-valuemax']});update();return ()=>observer.disconnect();
}

// Settings/Utility.lua MakeSlider: ten steps, 24px-high bars, end-cap images.
// Keep the native range as the keyboard/touch service binding and ARIA slider.
export function bindStepSlider(slider){
 const doc=slider.ownerDocument,win=doc.defaultView,frame=doc.createElement('div'),steps=doc.createElement('div');frame.className='epik-step-slider';steps.className='epik-slider-steps';steps.setAttribute('aria-hidden','true');
 slider.before(frame);frame.append(slider,steps);
 for(let i=0;i<10;i++)steps.append(doc.createElement('span'));
 const paint=()=>{const current=Math.round((Number(slider.value)-Number(slider.min))/(Number(slider.max)-Number(slider.min))*10);frame.dataset.disabled=String(slider.disabled);for(const [i,step] of [...steps.children].entries()){
  step.dataset.selected=String(i<current);if(i===0||i===9)step.style.backgroundImage='url("'+asset('Settings/Slider/'+(i<current?'Selected':'')+'Bar'+(i===0?'Left':'Right')+'.png')+'")';
 }};
 slider.addEventListener('input',paint);const observer=new win.MutationObserver(paint);observer.observe(slider,{attributes:true,attributeFilter:['disabled']});paint();return ()=>{observer.disconnect();slider.removeEventListener('input',paint);};
}

// Original PC Help groups. Browser bindings preserve Epikblox's actual keys;
// unsupported Roblox-only commands (drop/performance stats) are not advertised.
export const helpGroups=[
 ['Character Movement',[['Move Forward','W / Up Arrow'],['Move Backward','S / Down Arrow'],['Move Left','A / Left Arrow'],['Move Right','D / Right Arrow'],['Jump','Space']]],
 ['Accessories',[['Equip Tools','1, 2, 3…'],['Unequip Tools','1, 2, 3…'],['Use Tool','Left Mouse Button']]],
 ['Misc',[['Screenshot','Print Screen'],['Record Video','F12'],['Dev Console','F9'],['Mouselock','Shift'],['Hide / show GUI','F10']]],
 ['Camera Movement',[['Rotate','Right Mouse Button'],['Zoom In/Out','Mouse Wheel'],['Zoom In','I'],['Zoom Out','O']]],
 ['Menu Items',[['Epikblox Menu','Esc'],['Backpack','`'],['Playerlist','Tab'],['Chat','/']]],
];

export function bindChat(chat,button){
 const doc=chat.ownerDocument,win=doc.defaultView,config=source.chat,log=chat.querySelector('#epik-chat-log');let count=0,backgroundTimer,textTimer;
 const badge=doc.createElement('span');badge.className='epik-chat-counter';badge.hidden=true;button.append(badge);
 const clear=()=>{win.clearTimeout(backgroundTimer);win.clearTimeout(textTimer);};
 const fade=()=>{clear();backgroundTimer=win.setTimeout(()=>chat.dataset.backgroundFaded='true',config.ChatWindowBackgroundFadeOutTime*1000);textTimer=win.setTimeout(()=>chat.dataset.textFaded='true',config.ChatWindowTextFadeOutTime*1000);};
 const reveal=()=>{clear();chat.dataset.backgroundFaded='false';chat.dataset.textFaded='false';};
 const visible=()=>doc.documentElement.dataset.epikChatHidden!=='true';
 const reset=()=>{if(visible()){count=0;badge.hidden=true;button.setAttribute('aria-label','Chat');}};
 const messages=new win.MutationObserver(records=>{const added=records.reduce((n,r)=>n+r.addedNodes.length,0);if(!added)return;if(!visible()){count+=added;badge.textContent=count<100?String(count):'!';badge.hidden=false;button.setAttribute('aria-label','Chat, '+count+' unread messages');}chat.dataset.textFaded='false';fade();});
 if(log)messages.observe(log,{childList:true});
 const visibility=new win.MutationObserver(reset);visibility.observe(doc.documentElement,{attributes:true,attributeFilter:['data-epik-chat-hidden']});
 chat.addEventListener('mouseenter',reveal);chat.addEventListener('mouseleave',fade);chat.addEventListener('focusin',reveal);chat.addEventListener('focusout',fade);
 fade();return ()=>{clear();messages.disconnect();visibility.disconnect();badge.remove();chat.removeEventListener('mouseenter',reveal);chat.removeEventListener('mouseleave',fade);chat.removeEventListener('focusin',reveal);chat.removeEventListener('focusout',fade);};
}

// The engine still writes these compatibility image paths. Redirect the actual
// DOM images to the imported 2017 files; no legacy GUI artwork is rendered.
const legacyImages={
 '/assets/inventory/expand.png':'Backpack/Backpack.png',
 '/assets/inventory/collapse.png':'Backpack/Backpack_Down.png',
 '/assets/ui-2013/TouchControlsSheet.png':'TouchControlsSheet.png',
 '/assets/ui-2013/friend.png':'icon_friends_16.png',
 '/assets/ui-2013/outgoing.png':'icon_friendrequestsent_16.png',
 '/assets/ui-2013/incoming.png':'icon_friendrequestrecieved-16.png',
 '/assets/ui-2013/PlayerListExpand.png':'Backpack/ScrollUpArrow.png',
 '/assets/ui-2013/PlayerListCollapse.png':'Backpack/ScrollUpArrow.png',
};
export function convertEngineImages(doc){
 const update=node=>{if(node.nodeType!==1)return;for(const image of [node,...node.querySelectorAll('img,image')]){const key=image.tagName.toLowerCase()==='image'?'href':'src',value=image.getAttribute(key);if(legacyImages[value])image.setAttribute(key,asset(legacyImages[value]));}};
 update(doc.body);const observer=new doc.defaultView.MutationObserver(records=>{for(const r of records)if(r.type==='attributes')update(r.target);else for(const n of r.addedNodes)update(n);});
 observer.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src','href']});return ()=>observer.disconnect();
}
