import { readFileSync } from 'node:fs';

const tree = JSON.parse(readFileSync(new URL('./safechat.json',import.meta.url),'utf8'));
const phrases = new Set();
function index(nodes) {
  for (const node of nodes) {
    if (typeof node.id !== 'string' || typeof node.text !== 'string' || !Array.isArray(node.children)) throw new Error('Invalid safe chat phrases.');
    phrases.add(node.id);
    index(node.children);
  }
}
index(tree);

const chatTurns=new WeakMap();
export function claimChatTurn(player,now=Date.now()) {
  if(now-(chatTurns.get(player)??-Infinity)<1500)return false;
  chatTurns.set(player,now);return true;
}

export function handleSafeChat(player,data,broadcast) {
  if (!player || data?.type !== 'safechat' || typeof data.phrase !== 'string' || !phrases.has(data.phrase)) return false;
  if(!claimChatTurn(player))return false;
  broadcast({type:'safechat',id:player.id,name:player.name,phrase:data.phrase});
  return true;
}
