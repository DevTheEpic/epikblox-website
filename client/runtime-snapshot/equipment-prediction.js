// Predict only the held model. Damage, permissions and cooldowns stay on the server.
export function createEquipmentPrediction(){
 let sequence=0,pending=null;
 return {
  select(slot,send){
   const request={op:'equip',slot,equipSeq:++sequence};
   if(!send(request))return false;
   pending=request;return true;
  },
  status(data){
   if(data.dead||data.accountPaused||data.equipSeq===undefined||pending&&data.equipSeq>=pending.equipSeq)pending=null;
   return pending?{...data,equipped:pending.slot}:data;
  },
  reset(){sequence=0;pending=null;}
 };
}
