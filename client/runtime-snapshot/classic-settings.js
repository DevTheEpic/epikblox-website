const KEY='epikblox.classic2013.settings';
export const CLASSIC_DEFAULTS=Object.freeze({volume:1,graphics:'auto',controlMode:'Classic',touchMode:'Thumbstick',captureMode:'ask'});
export function createClassicSettings({storage,onChange=()=>{}}={}){
 let value={...CLASSIC_DEFAULTS};const listeners=new Set();
 function valid(key,input){
  if(key==='volume')return typeof input==='number'&&Number.isFinite(input)?Math.max(0,Math.min(1,input)):undefined;
  if(key==='graphics')return input==='auto'||Number.isInteger(input)&&input>=1&&input<=10?input:undefined;
  const choices={controlMode:['Classic','Mouse Lock Switch'],touchMode:['Thumbstick','Follow Thumbstick','Click to Move'],captureMode:['ask','save']};
  return choices[key]?.includes(input)?input:undefined;
 }
 try{storage??=globalThis.localStorage;const saved=JSON.parse(storage?.getItem(KEY)||'{}');for(const key of Object.keys(value)){const next=valid(key,saved?.[key]);if(next!==undefined)value[key]=next;}}catch{}
 return {get value(){return {...value};},set(key,input){const next=valid(key,input);if(next===undefined||value[key]===next)return false;value[key]=next;try{storage?.setItem(KEY,JSON.stringify(value));}catch{}onChange({...value},key);for(const fn of listeners)fn({...value},key);return true;},subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
}
