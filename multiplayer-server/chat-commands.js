import {isAdminName} from './admin-access.js';

const COMMANDS=Object.freeze({
  to:{op:'tp',needsTarget:true},
  tp:{op:'tp',needsTarget:true},
  bring:{op:'bring',needsTarget:true},
  kill:{op:'kill',needsTarget:true},
  fly:{op:'fly',needsTarget:false},
  unfly:{op:'fly',needsTarget:false,on:false}
});
const SELF_WORDS=new Set(['me','self']);
const PREFIX='?';

export function parseChatCommand(text) {
  if(typeof text!=='string'||!text.startsWith(PREFIX))return null;
  const parts=text.slice(PREFIX.length).trim().split(/\s+/).filter(Boolean);
  if(!parts.length)return null;
  const name=parts[0].toLowerCase();
  if(!Object.hasOwn(COMMANDS,name))return null;
  return {name,spec:COMMANDS[name],argument:parts[1]||''};
}

export function findPlayerByName(players,isOpen,query) {
  const wanted=query.toLowerCase();
  const open=[...players.values()].filter(isOpen);
  const exact=open.filter(player=>player.name.toLowerCase()===wanted);
  if(exact.length===1)return {player:exact[0]};
  const prefix=open.filter(player=>player.name.toLowerCase().startsWith(wanted));
  if(prefix.length===1)return {player:prefix[0]};
  return {error:prefix.length>1?'More than one player matches '+query+'.':'No player named '+query+'.'};
}

export function createChatCommands({players,isOpen,adminCommand,send}) {
  const reply=(admin,ok,message)=>send(admin.socket,ok
    ?{type:'chat-command',command:'admin',message}
    :{type:'chat-error',message});

  return function handle(player,data) {
    if(data?.type!=='chat'||typeof data.text!=='string'||data.text.length>160)return false;
    const command=parseChatCommand(data.text.trim());
    if(!command||!isAdminName(player.name))return false;

    const {spec,argument}=command;
    let targetId;
    if(spec.op==='fly'&&(!argument||SELF_WORDS.has(argument.toLowerCase())))targetId=player.id;
    else if(!argument){reply(player,false,'Use ?'+command.name+' <player>.');return true;}
    else if(SELF_WORDS.has(argument.toLowerCase())){
      if(spec.needsTarget){reply(player,false,'Pick another player.');return true;}
      targetId=player.id;
    } else {
      const found=findPlayerByName(players,isOpen,argument);
      if(found.error){reply(player,false,found.error);return true;}
      targetId=found.player.id;
    }

    let outcome=null;
    const capture=(socket,message)=>{
      if(socket===player.socket&&message?.type==='admin'&&message.op==='result')outcome=message;
      else send(socket,message);
    };
    adminCommand(player,{type:'admin',op:spec.op,target:targetId,on:spec.on},capture);
    if(!outcome)reply(player,false,'That command failed.');
    else reply(player,outcome.ok===true,String(outcome.message||''));
    return true;
  };
}
