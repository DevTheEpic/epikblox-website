// A four-stud, faceted terrain grid shared by rendering and both physics worlds.
export function terrainHeightAt(t,x,z) {
  if(!t)return null;
  const u=(x-t.origin[0])/t.cell,v=(z-t.origin[1])/t.cell;
  if(u<0||v<0||u>t.columns||v>t.rows)return null;
  const i=Math.min(t.columns-1,Math.floor(u)),j=Math.min(t.rows-1,Math.floor(v));
  const a=u-i,b=v-j,n=t.columns+1,k=j*n+i;
  const h00=t.heights[k],h10=t.heights[k+1],h01=t.heights[k+n],h11=t.heights[k+n+1];
  return a+b<=1?h00+(h10-h00)*a+(h01-h00)*b:
    h11+(h01-h11)*(1-a)+(h10-h11)*(1-b);
}

export function waterDepthAt(t,x,z) {
  const h=terrainHeightAt(t,x,z);
  return h===null||!Number.isFinite(t.waterLevel)?0:Math.max(0,t.waterLevel-h);
}

export function* iterateTerrainFaces(t,{mergeFlat=false,span=144}={}) {
  const n=t.columns+1;
  const point=(i,j)=>[t.origin[0]+i*t.cell,t.heights[j*n+i],t.origin[1]+j*t.cell];
  for(let j=0;j<t.rows;j++)for(let i=0;i<t.columns;i++) {
    const a=point(i,j),c=point(i,j+1);
    const material=t.materials[j*t.columns+i]||'grass';
    let end=i+1;const height=a[1],dx=t.heights[j*n+end]-height,dz=c[1]-height;
    // Adjacent coplanar flats and wedges can share vertices without changing shape.
    if(mergeFlat&&t.heights[(j+1)*n+end]===height+dx+dz){
      while(end<t.columns&&end%span!==0&&(t.materials[j*t.columns+end]||'grass')===material&&t.heights[j*n+end+1]===height+(end+1-i)*dx&&t.heights[(j+1)*n+end+1]===height+dz+(end+1-i)*dx)end++;
    }
    const b=point(end,j),d=point(end,j+1);
    yield {points:[a,c,b],material};yield {points:[b,c,d],material};i=end-1;
  }
  const wall=(a,b)=>{
    const c=[a[0],t.bottom,a[2]],d=[b[0],t.bottom,b[2]];
    return [{points:[a,b,c],material:'side'},{points:[b,d,c],material:'side'}];
  };
  for(let i=0;i<t.columns;i++){yield* wall(point(i,0),point(i+1,0));yield* wall(point(i+1,t.rows),point(i,t.rows));}
  for(let j=0;j<t.rows;j++){yield* wall(point(0,j+1),point(0,j));yield* wall(point(t.columns,j),point(t.columns,j+1));}
}
export const terrainFaces=t=>Array.from(iterateTerrainFaces(t));

export function terrainCollider(t) {
  const vertices=[],indices=[];
  for(const {points} of terrainFaces(t))for(const p of points){indices.push(indices.length);vertices.push(...p);}
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}

// Clip each submerged triangle against the shoreline. Water never covers hills.
export function* iterateWaterTriangles(t) {
  if(!Number.isFinite(t.waterLevel))return;
  const level=t.waterLevel,n=t.columns+1;
  const point=(i,j)=>[t.origin[0]+i*t.cell,t.heights[j*n+i],t.origin[1]+j*t.cell];
  const wet=(i,j)=>t.heights[j*n+i]<level&&t.heights[j*n+i+1]<level&&t.heights[(j+1)*n+i]<level&&t.heights[(j+1)*n+i+1]<level;
  function* clip(points){
    if(points.every(p=>p[1]>=level))return;
    const polygon=[];
    for(let i=0;i<3;i++) {
      const a=points[i],b=points[(i+1)%3],inside=a[1]<level,next=b[1]<level;
      if(inside)polygon.push([a[0],level+.025,a[2]]);
      if(inside!==next) {
        const f=(level-a[1])/(b[1]-a[1]);
        polygon.push([a[0]+(b[0]-a[0])*f,level+.025,a[2]+(b[2]-a[2])*f]);
      }
    }
    for(let i=1;i+1<polygon.length;i++)yield [polygon[0],polygon[i],polygon[i+1]];
  }
  for(let j=0;j<t.rows;j++)for(let i=0;i<t.columns;i++){
    if(t.heightfield&&wet(i,j)){
      let end=i+1;while(end<t.columns&&end%4!==0&&wet(end,j))end++;
      const a=point(i,j),b=point(end,j),c=point(i,j+1),d=point(end,j+1);
      for(const p of [a,b,c,d])p[1]=level+.025;
      yield [a,c,b];yield [b,c,d];i=end-1;
    }else{
      const a=point(i,j),b=point(i+1,j),c=point(i,j+1),d=point(i+1,j+1);
      yield* clip([a,c,b]);yield* clip([b,c,d]);
    }
  }
}
export const waterTriangles=t=>Array.from(iterateWaterTriangles(t));
