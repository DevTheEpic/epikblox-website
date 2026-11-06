const marker='/* Epik owner screen control 93 */\n';
export function patchScreenClient93(source){
 if(source.includes(marker))return source;
 const needle='if(ke)return;let fe=new URL(ee.server)';if(source.split(needle).length!==2)throw Error('Screen93 ticket signature changed');
 return marker+'import {setScreenTicket93 as __screenTicket93} from "/screen-effects93.js?v=93";\n'+source.replace(needle,'if(ke)return;__screenTicket93(ee.screenSession);let fe=new URL(ee.server)');
}
