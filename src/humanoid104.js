const MARKER='/* EpikBlox Humanoid 104 */';
export function patchHumanoid104(source){
 if(source.startsWith(MARKER))return source;
 const once=(from,to)=>{if(source.split(from).length!==2)throw Error('Humanoid source signature changed: '+from.slice(0,75));source=source.replace(from,to);};
 once('function ky(s,{mode:e="Thumbstick"}={})','Iu=__humanoidPhysics104(Iu);function ky(s,{mode:e="Thumbstick"}={})');
 once('Xe.position.copy(Cn.translation());','__bindHumanoid104(ce,dt);Xe.position.copy(Cn.translation());');
 once('function Y(){Vi.clear()','function Y(){dt.humanoid.ClearInput();Vi.clear()');
 once('(tt.j||Math.hypot(tt.x,tt.z)>.05)&&ce.dancePlayback.cancel()','tt=dt.humanoid.ResolveInput(tt,T.__epikPocket94||Qn||$t||ce.dead),(tt.j||Math.hypot(tt.x,tt.z)>.05)&&ce.dancePlayback.cancel()');
 once('let St=At.players.get(O.id);St&&O.v','let St=At.players.get(O.id);__bindHumanoid104(fe,St);St&&O.v');
 once('function $f(O,ee){','function $f(O,ee){O.humanoid?.ApplySnapshot(ee);');
 once('ce.setState(__epikState91(dt))','ce.setState(__humanoidAnimation104(ce,dt))');
 once('tt.setState(__epikState91(Bt))','tt.setState(__humanoidAnimation104(tt,Vt<1?xn:Bt))');
 once('__epikMotion72(tt,Bt,ee)','__epikMotion72(tt,Vt<1?xn:Bt,ee)');
 once('tt.swimMotion.update(ee,false,Bt.speed,!!tt.equipped)','tt.swimMotion.update(ee,false,(Vt<1?xn:Bt).speed,!!tt.equipped)');
 once('mn(tt,Bt.inWater?"Idle":Bt.state,Bt.speed)','mn(tt,(Vt<1?xn:Bt).inWater?"Idle":(Vt<1?xn:Bt).state,(Vt<1?xn:Bt).speed)');
 once('At.world.free(),_.dispose()','At.dispose(),_.dispose()');
 return MARKER+'\nimport {installHumanoidPhysics104 as __humanoidPhysics104,bindHumanoid104 as __bindHumanoid104,humanoidAnimation104 as __humanoidAnimation104} from "/humanoid104.js?v=104";\n'+source;
}
