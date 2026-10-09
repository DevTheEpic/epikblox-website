import {paintAvatar,palette} from '/avatars.js';
import {CATALOG_ITEMS} from '/catalog-items.js';

// Use display characters, never change or borrow a member's saved appearance.
const TSHIRT='1753f1d6-1781-45b3-90d0-f7ad109f19cb'; // Epikblox Logo T-Shirt
const clothingColors=[palette.Blue,palette.Red,palette.Green,palette.Orange,palette.Purple,palette.White,palette.Black];

function shuffled(values,random){
  const result=[...values];
  for(let i=result.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}

export function makeClubAvatars(random=Math.random){
  const hats=shuffled(CATALOG_ITEMS.filter(item=>item.slot==='hat'),random);
  const shirts=shuffled(clothingColors,random);
  const pants=shuffled(clothingColors,random);
  return Array.from({length:3},(_,index)=>({
    colors:{
      head:palette.Yellow,leftarm:palette.Yellow,rightarm:palette.Yellow,
      torso:shirts[index],leftleg:pants[index],rightleg:pants[index]
    },
    equipped:[hats[index%hats.length].id,TSHIRT],
    face:'Smile',material:'normal'
  }));
}

const images=[...document.querySelectorAll('[data-club-avatar]')];
const profiles=makeClubAvatars();
await Promise.all(images.map((image,index)=>{
  const profile=profiles[index];
  return paintAvatar(image,profile.colors,'',profile.material,profile.equipped,profile.face);
}));
