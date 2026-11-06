export const CATALOG_ITEMS=Object.freeze([
  Object.freeze({id:'2026-epikblox-visor',name:'2026 Visor',category:'accessories',slot:'hat',price:0,model:'/assets/accessories/2026-epikblox-visor.glb',creator:Object.freeze({name:'Bustus',id:4})}),
  Object.freeze({id:'cone',name:'Cone',category:'accessories',slot:'hat',price:0,model:'/assets/accessories/cone.glb',fit:'cone',creator:Object.freeze({name:'Bob',id:15})}),
  Object.freeze({id:'cheez-hat',name:'Cheez Hat',category:'accessories',slot:'hat',price:0,model:'/assets/accessories/cheez-hat.glb',fit:'top',creator:Object.freeze({name:'Bustus',id:4})}),
  Object.freeze({id:'teapot-hat',name:'Teapot Hat',category:'accessories',slot:'hat',price:0,model:'/assets/accessories/teapot-hat.glb',fit:'teapot',creator:Object.freeze({name:'Bustus',id:4})})
]);
export const catalogItem=id=>CATALOG_ITEMS.find(item=>item.id===id);
