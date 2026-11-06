const colors=['#fd2943','#01a2ff','#02b857','#b766ef','#ffb000','#ee87bb','#d7c59a','#ef8248'];
export function playerColor(name) {
  let hash=0;
  for(const char of String(name).toLowerCase())hash=(Math.imul(hash,31)+char.charCodeAt(0))|0;
  return colors[(hash>>>0)%colors.length];
}

export function choosePlayerColor(name,used) {
  const preferred=playerColor(name),start=colors.indexOf(preferred);
  for(let i=0;i<colors.length;i++){const color=colors[(start+i)%colors.length];if(!used.has(color))return color;}
  return preferred;
}
