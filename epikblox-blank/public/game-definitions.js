export const GAMES=Object.freeze({
  crossroads:{name:'Crossroads',map:'/map.json?v=5',play:'/play/test/',tools:[1,2,3,4]},
  doomspire:{name:'DoomSpire and Towers',map:'/maps/doomspire.json',play:'/play/doomspire/',tools:[1,2,3,4,5,6,7,8,9,10]},
  fencing:{name:'Fencing',map:'/maps/fencing.json',play:'/play/fencing/',tools:[2]},
  'midnight-sword-fight':{name:'Midnight Sword Fight',map:'/maps/midnight-sword-fight.json',play:'/play/midnight-sword-fight/',tools:[2]},
  'speeding-wall':{name:'Be Crushed by a Speeding Wall!',map:'/maps/speeding-wall.json',play:'/play/speeding-wall/',tools:[]},
  'moon-falling':{name:'OH NOES! The moon is falling!',map:'/maps/moon-falling.json',play:'/play/moon-falling/',tools:[]},
  'terrian-test':{name:'Terrian Test',map:'/maps/terrian-test.json',play:'/play/terrian-test/',tools:[]},
  'teapots-of-doom':{name:'Dodge The Teapots of Doom',map:'/maps/teapots-of-doom.json',play:'/play/teapots-of-doom/',tools:[]}
});
export const gameById=id=>Object.hasOwn(GAMES,id)?GAMES[id]:null;
