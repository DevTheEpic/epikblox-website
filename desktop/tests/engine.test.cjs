const test=require('node:test'),assert=require('node:assert/strict');
test('desktop camera checks match the original bounds checks while sharing one scratch box',async()=>{
 const T=await import('three'),{createCameraBodyCheck}=await import('../runtime/camera-body-check.js'),check=createCameraBodyCheck(),root=new T.Group();
 const parts={};for(let i=0;i<6;i++){const part=new T.Mesh(new T.BoxGeometry(1,2,1));part.position.set(i,0,0);part.rotation.y=i/6;root.add(part);parts[i]=part;}root.updateMatrixWorld(true);const actor={root,parts};
 const expected=new T.Box3(),used=new Set(),old=T.Box3.prototype.setFromObject;
 const points=Array.from({length:120},(_,i)=>new T.Vector3(i/15-1,.5,Math.sin(i)*.5));
 const answers=points.map(p=>Object.values(parts).some(mesh=>expected.setFromObject(mesh).containsPoint(p)));
 T.Box3.prototype.setFromObject=function(...args){used.add(this);return old.apply(this,args);};
 try{for(let i=0;i<points.length;i++)assert.equal(check(actor,points[i]),answers[i]);assert.equal(used.size,1);}finally{T.Box3.prototype.setFromObject=old;for(const mesh of Object.values(parts))mesh.geometry.dispose();}
});
