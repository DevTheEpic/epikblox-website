// The original R15 composite meshes map each part's UV atlas into the
// classic 585x559 clothing template. Preserve that mapping at import time.
export function clothingMapper(composite,width,height){
 const triangles=composite.indices.map(ids=>ids.map(i=>composite.vertices[i]));
 const bary=(p,a,b,c)=>{const ax=a[0]-c[0],ay=a[1]-c[1],bx=b[0]-c[0],by=b[1]-c[1],d=ax*by-ay*bx;if(Math.abs(d)<1e-8)return null;const u=((p[0]-c[0])*by-(p[1]-c[1])*bx)/d,v=(ax*(p[1]-c[1])-ay*(p[0]-c[0]))/d;return [u,v,1-u-v];};
 return (u,v)=>{
  const p=[u*width,v*height];let best=null,score=Infinity;
  for(const t of triangles){const w=bary(p,...t);if(!w)continue;const outside=w.reduce((s,x)=>s+Math.max(0,-x),0);if(outside<score){best={t,w};score=outside;if(outside<1e-7)break;}}
  if(!best)throw Error('Invalid R15 composite mesh');
  const {t,w}=best;return [t.reduce((s,p,i)=>s+p[6]*w[i],0),1-t.reduce((s,p,i)=>s+p[7]*w[i],0),1];
 };
}
