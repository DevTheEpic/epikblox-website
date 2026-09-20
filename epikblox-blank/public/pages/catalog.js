import {browse} from '/pages/classic-browse.js';
const modes={TopFavorites:'Favorite',BestSelling:'Best Selling',RecentlyUpdated:'Recently Updated',ForSale:'For Sale',PublicDomain:'Public Domain'};
const categories={'8':'Hats','2':'T-Shirts','11':'Shirts','12':'Pants','13':'Decals','10':'Models','9':'Places'};
const times={PastWeek:'Past Week',PastDay:'Past Day',PastMonth:'Past Month',AllTime:'All-time'};
browse({m:modes,c:categories,t:times},state=>{
  document.getElementById('catalog-heading').textContent=modes[state.m]+' '+categories[state.c]+', '+times[state.t];
  document.getElementById('empty').textContent=state.q.trim()?'No items match “'+state.q.trim()+'”. The catalog is empty for now.':'There are no items in the catalog yet.';
},{c:'8'});
