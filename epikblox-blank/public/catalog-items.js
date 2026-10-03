export const CATALOG_ITEMS=Object.freeze([
  Object.freeze({id:'2026-epikblox-visor',name:'2026 EpikBlox Visor',category:'accessories',slot:'hat',price:0,model:'/assets/accessories/2026-epikblox-visor.glb'}),
  Object.freeze({id:'cone',name:'Cone',category:'accessories',slot:'hat',price:0,model:'/assets/accessories/cone.glb',fit:'top',creator:Object.freeze({name:'Bob',id:15})})
]);
export const catalogItem=id=>CATALOG_ITEMS.find(item=>item.id===id);
