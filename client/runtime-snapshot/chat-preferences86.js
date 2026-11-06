const states=new WeakMap();
const key=name=>String(name||'').trim().toLowerCase();
function state(doc){if(!states.has(doc))states.set(doc,new Set());return states.get(doc);}
export const isChatMuted=(name,doc=globalThis.document)=>!!doc&&state(doc).has(key(name));
export function setChatMuted(name,muted,doc=globalThis.document){
 if(!doc||!key(name))return;const names=state(doc);if(muted)names.add(key(name));else names.delete(key(name));
 doc.dispatchEvent(new doc.defaultView.CustomEvent('epik-chat-mute-change',{detail:{name,muted:!!muted}}));
}
