export const materialChoices = [
  {id:'normal',label:'Normal',repeat:.25,shininess:9,specular:.4},
  {id:'diamondplate',label:'Diamond Plate',color:'#929292',repeat:.25,shininess:160,specular:.9},
  {id:'wood',label:'Wood',color:'#b99264',repeat:.25,shininess:32,specular:.25},
  {id:'slate',label:'Slate',color:'#8b9299',repeat:.25,shininess:20,specular:.14},
  {id:'concrete',label:'Concrete',color:'#b8b8b0',repeat:.25,shininess:22,specular:.07},
  {id:'aluminum',label:'Aluminum',color:'#b9bdc2',repeat:.25,shininess:240,specular:.94},
  {id:'ice',label:'Ice',color:'#a4ccde',repeat:.25,shininess:190,specular:1},
  {id:'grass',label:'Grass',color:'#60924a',repeat:.25,shininess:18,specular:.17},
  {id:'sand',label:'Sand',color:'#d7c59a',repeat:.125,shininess:3,specular:.04},
  {id:'water',label:'Water (2013)',color:'#167bac',repeat:.05,shininess:160,specular:.85}
];

export const materialIds = materialChoices.map(material => material.id);

export function canChooseMaterial(username) {
  return typeof username === 'string' && ['bustus','classicisbetter','kaynem12'].includes(username.trim().toLowerCase());
}

export function materialFor(username,value) {
  if (!canChooseMaterial(username)) return 'normal';
  return materialIds.includes(value) ? value :
    username.trim().toLowerCase() === 'bustus' ? 'diamondplate' : 'normal';
}
