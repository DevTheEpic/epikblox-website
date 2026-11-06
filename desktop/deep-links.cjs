const {SITE}=require('./routing.cjs');
const official=new Set(['crossroads','test','doomspire','fencing','midnight-sword-fight','speeding-wall','moon-falling','terrian-test','teapots-of-doom']);
function parseLaunchLink(value){
 if(typeof value!=='string'||value.length>512)return null;
 try{
  const u=new URL(value);
  if(u.protocol==='epikblox:'&&u.hostname==='build'&&!u.username&&!u.password&&!u.port&&!u.hash&&['','/'].includes(u.pathname)){
   if([...u.searchParams.keys()].some(k=>k!=='game')||u.searchParams.getAll('game').length>1)return null;
   const id=u.searchParams.get('game');if(id&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))return null;
   return SITE+'/build'+(id?'?'+new URLSearchParams({game:id}):'');
  }
  if(u.protocol!=='epikblox:'||u.hostname!=='play'||!['','/'].includes(u.pathname)||u.username||u.password||u.port||u.hash)return null;
  if([...u.searchParams.keys()].some(k=>!['game','serverId'].includes(k)))return null;
  if(u.searchParams.getAll('game').length!==1||u.searchParams.getAll('serverId').length>1)return null;
  const game=u.searchParams.get('game'),server=u.searchParams.get('serverId');
  if(!official.has(game)&&!/^community:[1-9][0-9]{0,14}$/.test(game||''))return null;
  if(server&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(server))return null;
  const target=new URL(game.startsWith('community:')?'/play/community/'+game.slice(10)+'/':'/play/'+game+'/',SITE);
  if(server)target.searchParams.set('serverId',server);
  return target.href;
 }catch{return null;}
}
function launchFromArguments(args){return Array.isArray(args)?args.map(parseLaunchLink).find(Boolean)||null:null;}
function createLaunchQueue({load,ready=()=>true}){
 let pending=null,last=null;
 return {
  receive(args){const target=launchFromArguments(args);if(!target)return false;pending=target;if(ready())this.flush();return true;},
  flush(){if(!pending||!ready())return false;const target=pending;pending=null;last=target;load(target);return true;},
  get pending(){return pending;},get last(){return last;}
 };
}
module.exports={parseLaunchLink,launchFromArguments,createLaunchQueue};
