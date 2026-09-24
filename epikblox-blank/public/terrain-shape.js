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

export function terrainFaces(t) {
  const faces=[],n=t.columns+1;
  const point=(i,j)=>[t.origin[0]+i*t.cell,t.heights[j*n+i],t.origin[1]+j*t.cell];
  for(let j=0;j<t.rows;j++)for(let i=0;i<t.columns;i++) {
    const a=point(i,j),b=point(i+1,j),c=point(i,j+1),d=point(i+1,j+1);
    const material=t.materials[j*t.columns+i]||'grass';
    faces.push({points:[a,c,b],material},{points:[b,c,d],material});
  }
  const wall=(a,b)=>{
    const c=[a[0],t.bottom,a[2]],d=[b[0],t.bottom,b[2]];
    faces.push({points:[a,b,c],material:'side'},{points:[b,d,c],material:'side'});
  };
  for(let i=0;i<t.columns;i++){wall(point(i,0),point(i+1,0));wall(point(i+1,t.rows),point(i,t.rows));}
  for(let j=0;j<t.rows;j++){wall(point(0,j+1),point(0,j));wall(point(t.columns,j),point(t.columns,j+1));}
  return faces;
}

export function terrainCollider(t) {
  const vertices=[],indices=[];
  for(const {points} of terrainFaces(t))for(const p of points){indices.push(indices.length);vertices.push(...p);}
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}

// Clip each submerged triangle against the shoreline. Water never covers hills.
export function waterTriangles(t) {
  if(!Number.isFinite(t.waterLevel))return [];
  const out=[],level=t.waterLevel;
  for(const {points,material} of terrainFaces(t)) {
    if(material==='side'||points.every(p=>p[1]>=level))continue;
    const polygon=[];
    for(let i=0;i<3;i++) {
      const a=points[i],b=points[(i+1)%3],inside=a[1]<level,next=b[1]<level;
      if(inside)polygon.push([a[0],level+.025,a[2]]);
      if(inside!==next) {
        const f=(level-a[1])/(b[1]-a[1]);
        polygon.push([a[0]+(b[0]-a[0])*f,level+.025,a[2]+(b[2]-a[2])*f]);
      }
    }
    for(let i=1;i+1<polygon.length;i++)out.push([polygon[0],polygon[i],polygon[i+1]]);
  }
  return out;
}
