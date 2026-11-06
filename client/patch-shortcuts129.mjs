export function patchShortcuts129(source){
 const old='F10 / Shift+F10',next='F10';
 return source.replaceAll(old,next).replaceAll('Graphics quality up / down','Hide / show GUI').replaceAll('Graphics Level','Hide / show GUI').replaceAll('F10 / Shift + F10','F10');
}
