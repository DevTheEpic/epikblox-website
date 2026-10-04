const roles=new Map([
  ["gnarpy",{label:"DEV",color:"#ff6b6b"}],
  ["bob",{label:"Modeler",color:"#6fd36f"}],
  ["bustus",{label:"Owner",color:"#ffd24a"}]
]);

export function roleFor(username) {
  if(typeof username!=="string")return null;
  return roles.get(username.trim().toLowerCase())??null;
}
