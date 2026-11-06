export const PACKAGES126 = Object.freeze({
  '80': Object.freeze({bobux:80,cents:99,ribbon:''}),
  '400': Object.freeze({bobux:400,cents:499,ribbon:'Most Popular'}),
  '800': Object.freeze({bobux:800,cents:999,ribbon:''}),
  '1000': Object.freeze({bobux:1000,cents:1999,ribbon:''}),
  '2000': Object.freeze({bobux:2000,cents:3999,ribbon:''}),
  '5000': Object.freeze({bobux:5000,cents:5999,ribbon:'Best Value'})
});

export function selectedPackage126(search) {
  const values=new URLSearchParams(search).getAll('package');
  return values.length===1 && Object.hasOwn(PACKAGES126,values[0]) ? PACKAGES126[values[0]] : null;
}

export function mountCheckout126(doc=document,search=location.search) {
  const root=doc.getElementById('CheckoutContainer126');
  if(!root)return;
  const selected=selectedPackage126(search);
  root.querySelector('[data-checkout-order]').hidden=!selected;
  root.querySelector('[data-checkout-empty]').hidden=!!selected;
  if(!selected)return;
  const amount=selected.bobux.toLocaleString('en-US')+' Bobux';
  const price=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(selected.cents/100);
  for(const node of root.querySelectorAll('[data-order-bobux]'))node.textContent=amount;
  for(const node of root.querySelectorAll('[data-order-price]'))node.textContent=price;
  const ribbon=root.querySelector('[data-order-ribbon]');
  ribbon.textContent=selected.ribbon;ribbon.hidden=!selected.ribbon;
}

if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>mountCheckout126(),{once:true});
  else mountCheckout126();
}
