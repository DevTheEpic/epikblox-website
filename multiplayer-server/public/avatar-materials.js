export const materialChoices = [
  {id:'normal',label:'Normal'},
  {id:'diamondplate',label:'Diamond Plate',color:'#929292',repeat:2.4,shininess:25},
  {id:'wood',label:'Wood',file:'WoodFallback.png',color:'#b99264',repeat:.5,shininess:8},
  {id:'slate',label:'Slate',file:'SlateTileMono.png',color:'#8b9299',repeat:.5,shininess:8},
  {id:'concrete',label:'Concrete',file:'ConcreteFallback.png',color:'#b8b8b0',repeat:.5,shininess:5},
  {id:'aluminum',label:'Aluminum',file:'AluminumFallback.png',color:'#b9bdc2',repeat:.8,shininess:45},
  {id:'ice',label:'Ice',file:'IceFallback.png',color:'#a4ccde',repeat:.5,shininess:60},
  {id:'grass',label:'Grass',file:'Grass_Texture_gray.jpg',color:'#60924a',repeat:.5,shininess:3}
];

export const materialIds = materialChoices.map(material => material.id);

export function canChooseMaterial(username) {
  return typeof username === 'string' && ['bustus','classicisbetter'].includes(username.trim().toLowerCase());
}

export function materialFor(username,value) {
  if (!canChooseMaterial(username)) return 'normal';
  return materialIds.includes(value) ? value :
    username.trim().toLowerCase() === 'bustus' ? 'diamondplate' : 'normal';
}

