import {isSongId} from './boombox.js';

const TEXTURES=Object.freeze(['default','daheckers','checker','brick','grid','wood','noise']);
const COLOR=/^#[0-9a-f]{6}$/;

export const createFx=()=>({sky:'default',texture:'default',song:null,hidden:new Set()});
export const fxOf=room=>room.fx??=createFx();

export function fxSnapshot(room,time=Date.now()) {
  const fx=fxOf(room);
  return {
    sky:fx.sky,
    texture:fx.texture,
    hidden:[...fx.hidden],
    song:fx.song?{song:fx.song.song,loop:fx.song.loop,age:Math.round(Math.max(0,time-fx.song.startedAt)/100)/10}:null
  };
}

export function rexckerExtensions({remove,now=()=>Date.now()}) {
  return ({result,find,other,isOpen})=>{
    const subjects=(admin,data)=>{
      if(data.all===true)return [...admin.room.players.values()].filter(isOpen);
      if(typeof data.target==='string'&&data.target!==admin.id) {
        const target=find(data.target);
        return target&&target.room===admin.room?[target]:[];
      }
      return [admin];
    };

    return new Map([
      ['invisible',(admin,data)=>{
        const list=subjects(admin,data);
        if(!list.length){result(admin,false,'Pick a player in your game.');return null;}
        const fx=fxOf(admin.room);
        const on=typeof data.on==='boolean'?data.on:!fx.hidden.has(list[0].id);
        for(const player of list) {
          if(on)fx.hidden.add(player.id);
          else fx.hidden.delete(player.id);
        }
        admin.room.broadcast({type:'fx',op:'invisible',ids:list.map(player=>player.id),on});
        const who=list.length===1?(list[0]===admin?'you':list[0].name):list.length+' players';
        result(admin,true,(on?'Hid ':'Showed ')+who+'.');
        return who+(on?' hidden':' visible');
      }],
      ['sky',(admin,data)=>{
        const color=typeof data.color==='string'?data.color.toLowerCase():'';
        if(color!=='default'&&!COLOR.test(color)){result(admin,false,'Use a colour like #1e6bff.');return null;}
        fxOf(admin.room).sky=color;
        admin.room.broadcast({type:'fx',op:'sky',color});
        result(admin,true,color==='default'?'Sky restored.':'Sky is now '+color+'.');
        return 'sky '+color;
      }],
      ['texture',(admin,data)=>{
        if(!TEXTURES.includes(data.name)){result(admin,false,'Pick a texture.');return null;}
        fxOf(admin.room).texture=data.name;
        admin.room.broadcast({type:'fx',op:'texture',name:data.name});
        result(admin,true,data.name==='default'?'Textures restored.':'Parts are now '+data.name+'.');
        return 'texture '+data.name;
      }],
      ['song',(admin,data)=>{
        const fx=fxOf(admin.room);
        if(data.song==='stop') {
          fx.song=null;
          admin.room.broadcast({type:'fx',op:'song',song:null});
          result(admin,true,'Song stopped.');
          return 'song stopped';
        }
        if(!isSongId(data.song)){result(admin,false,'Pick a song.');return null;}
        fx.song={song:data.song,loop:data.loop!==false,startedAt:now()};
        admin.room.broadcast({type:'fx',op:'song',song:data.song,loop:fx.song.loop,age:0});
        result(admin,true,'Playing for everyone in this game.');
        return 'song '+data.song;
      }],
      ['reset',admin=>{
        admin.room.fx=createFx();
        admin.room.broadcast({type:'fx',op:'reset'});
        result(admin,true,'Effects reset.');
        return 'effects reset';
      }],
      ['kick',(admin,data)=>{
        const target=other(admin,data);
        if(!target)return null;
        fxOf(target.room).hidden.delete(target.id);
        remove(target);
        result(admin,true,'Kicked '+target.name+'.');
        return target.name;
      }]
    ]);
  };
}
