import {forumTextAllowed} from './forum-filter.js';
import {claimChatTurn} from './safechat.js';

export function handleChat(player,data,broadcast,reply=()=>{}) {
  if(!player||data?.type!=='chat')return false;
  if(typeof data.text!=='string'||data.text.length>160){reply({type:'chat-error',message:'Use 160 characters or fewer.'});return false;}
  const text=data.text.replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim();
  if(!text){reply({type:'chat-error',message:'Type a message first.'});return false;}
  if(!claimChatTurn(player)){reply({type:'chat-error',message:'Wait a moment before sending another message.'});return false;}
  if(!forumTextAllowed(text)){reply({type:'chat-error',message:'That message was blocked by the forum filter. Please reword it.'});return false;}
  broadcast({type:'chat',id:player.id,name:player.name,text});
  return true;
}
