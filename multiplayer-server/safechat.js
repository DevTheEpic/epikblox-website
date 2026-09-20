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

export function handleSafeChat(player,data,broadcast) {
  if (!player || data?.type !== 'safechat' || typeof data.phrase !== 'string' || !phrases.has(data.phrase)) return false;
  const now = Date.now();
  if (now-(player.lastSafeChat ?? -Infinity) < 1500) return false;
  player.lastSafeChat = now;
  broadcast({type:'safechat',id:player.id,name:player.name,phrase:data.phrase});
  return true;
}
