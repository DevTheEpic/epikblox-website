export const BASE2_ID='a8810002-0000-4000-8000-000000000002';
export const canUseBase2=user=>!!user&&user.playerId===4&&String(user.username||'').toLowerCase()==='bustus';
// Rig selection is a property of the equipped package. The old selector and
// saved bodyType flag no longer grant or select a rig.
export const canChooseBodyType=()=>false;
export const bodyTypeFor=user=>canUseBase2(user)&&user.data?.ownedItems?.includes(BASE2_ID)&&user.data?.equippedItems?.includes(BASE2_ID)?'R15':'R6';
export function validateBodyType(_user,value){return value===undefined?null:{error:'Body type is selected by your character package.',status:403};}
