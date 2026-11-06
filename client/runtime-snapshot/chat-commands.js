const STAFF=new Set(['bustus','gnarpy']);
const GEAR=['boombox','epikcola'];
const STAFF_ACTIONS=new Map([['kill','Kill'],['fling','Fling']]);
const ROSTER_WAIT=5000;

export const canUseStaffCommands=name=>typeof name==='string'&&STAFF.has(name.trim().toLowerCase());

export function createChatCommands({username,giveTool,sendAdmin,canAdmin,reply}) {
  const staff=canUseStaffCommands(username);
  let pending=null,lastRun=0;

  function runStaff(action,args) {
    const target=args.join(' ').trim().toLowerCase();
    if(!target) {
      reply('Usage: !'+action+' all | <player>');
      return;
    }
    if(!canAdmin()) {
      reply('Your account does not have admin rights on the game server.');
      return;
    }
    pending={action,target,at:performance.now()};
    lastRun=performance.now();
    if(!sendAdmin({op:'roster'})) {
      pending=null;
      reply('Could not reach the game server. Try again.');
    }
  }

  function run(text) {
    const match=/^([?!])([a-z]+)(?:\s+(.*))?$/i.exec(text.trim());
    if(!match)return false;
    const prefix=match[1];
    const name=match[2].toLowerCase();
    const args=(match[3]||'').split(/\s+/).filter(Boolean);

    if(prefix==='?'&&name==='give') {
      const item=(args[0]||'').toLowerCase();
      if(!GEAR.includes(item)) {
        reply('Usage: ?give boombox | epikcola');
        return true;
      }
      reply(giveTool(item));
      return true;
    }

    if(prefix==='!'&&STAFF_ACTIONS.has(name)&&staff) {
      runStaff(name,args);
      return true;
    }

    return false;
  }

  function onRoster(data) {
    const request=pending;
    pending=null;
    if(!request||performance.now()-request.at>ROSTER_WAIT)return;
    const players=Array.isArray(data.players)?data.players:[];
    const me=players.find(entry=>entry.self);
    const targets=players.filter(entry=>
      !entry.self&&
      me&&
      entry.game===me.game&&
      (request.target==='all'||String(entry.name).toLowerCase()===request.target)
    );
    if(!targets.length) {
      reply(request.target==='all'?'No other players in your game.':'No player named "'+request.target+'" in your game.');
      return;
    }
    let sent=0;
    for(const entry of targets) {
      if(sendAdmin({op:request.action,target:entry.id}))sent++;
    }
    reply(STAFF_ACTIONS.get(request.action)+' sent to '+sent+(sent===1?' player.':' players.'));
  }

  function onResult(data) {
    if(data.ok!==false)return;
    if(!pending&&performance.now()-lastRun>ROSTER_WAIT)return;
    pending=null;
    lastRun=0;
    reply(String(data.message||'The server rejected that command.'));
  }

  return {
    run,
    message(data) {
      if(!staff)return;
      if(data.op==='roster')onRoster(data);
      else if(data.op==='result')onResult(data);
    }
  };
}
