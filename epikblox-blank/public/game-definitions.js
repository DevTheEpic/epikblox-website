export const GAMES=Object.freeze({
  crossroads:{name:'Crossroads',map:'/map.json?v=5',play:'/play/test/',tools:[1,2,3,4]},
  doomspire:{name:'DoomSpire and Towers',map:'/maps/doomspire.json',play:'/play/doomspire/',tools:[1,2,3,4,5,6,7,8,9,10]},
  'moon-falling':{name:'OH NOES! The moon is falling!',map:'/maps/moon-falling.json',play:'/play/moon-falling/',tools:[]}
});
export const gameById=id=>Object.hasOwn(GAMES,id)?GAMES[id]:null;
