export function gameplayLabMap97(){
 const parts=[],stations=[];
 const box=(id,p,s,color='#7895a5',extra={})=>{parts.push({id,name:id,p,s,q:[0,0,0,1],shape:1,color,surface:'smooth',solid:true,anchored:true,alpha:1,surfaces:[0,0,0,0,0,0],...extra});return parts.length-1;};
 box('baseplate',[0,-1,0],[220,2,180],'#77838b');
 stations.push({name:'Flat movement',p:[0,.06,0],look:[0,5,25]});
 // Separate touching slabs at the same height, plus a small authored seam.
 for(let i=0;i<12;i++)box('seam-'+i,[-44+i*4,.1,-28],[3.99,.2,10],i%2?'#8f9ca6':'#a4afb7');
 stations.push({name:'Floor seams',p:[-48,.24,-28],look:[0,5,-28]});
 for(let i=0;i<8;i++)box('stair-'+i,[-35,(i+1)*.25,26+i*2],[10,(i+1)*.5,2],'#859db2');
 box('stair-landing',[-35,2,45],[10,4,10],'#859db2');
 stations.push({name:'Stairs',p:[-35,.04,20],look:[-35,6,45]});
 box('three-stud-obstacle',[-15,1.5,32],[8,3,4],'#bd815c');
 stations.push({name:'Tall obstacle',p:[-15,.04,24],look:[-15,5,36]});
 for(const [degrees,x] of [[20,15],[40,35],[65,55]]){
  const a=degrees*Math.PI/180,length=20;
  box('slope-'+degrees,[x,Math.sin(a)*length/2+.5,38],[10,1,length],'#839f86',{q:[-Math.sin(a/2),0,0,Math.cos(a/2)]});
  stations.push({name:degrees+'° slope',p:[x,.04,24],look:[x,7,45]});
 }
 box('narrow-platform',[-35,5.5,65],[2,1,20],'#a9a2bd');
 box('ledge-start',[-35,2.5,55],[10,5,6],'#a9a2bd');
 stations.push({name:'Narrow ledge',p:[-35,6.04,58],look:[-35,7,75]});
 box('corner-x',[38,6,-8],[16,12,1],'#9c8d88');box('corner-z',[46,6,-16],[1,12,16],'#9c8d88');
 stations.push({name:'Wall and corner',p:[38,.04,-18],look:[44,5,-8]});
 box('low-ceiling',[-20,6.65,-52],[20,1,12],'#929396');
 stations.push({name:'Low ceiling',p:[-20,.04,-52],look:[-20,4,-40]});
 for(let i=0;i<8;i++)box('ladder-rung-'+i,[-70,1+i*1.5,30],[6,.35,.75],'#b8a66d');
 box('ladder-top',[-70,11.5,35],[10,1,8],'#b8a66d');
 stations.push({name:'Ladder',p:[-70,.04,25],look:[-70,8,30]});
 box('loose-small',[20,1.1,-42],[2,2,2],'#bd8d57',{anchored:false,loose:true});
 box('loose-large',[28,2.1,-42],[4,4,4],'#bd8d57',{anchored:false,loose:true});
 box('connected-a',[38,1.1,-42],[2,2,2],'#aa8061',{anchored:false});box('connected-b',[40,1.1,-42],[2,2,2],'#aa8061',{anchored:false});
 stations.push({name:'Loose and connected objects',p:[20,.04,-50],look:[30,4,-40]});
 const platform=box('moving-platform',[65,1,-50],[12,2,12],'#678e9e',{behavior:'lab-platform'});
 stations.push({name:'Moving platform',p:[65,2.04,-50],look:[65,6,-35]});
 return {name:'EpikBlox private control lab',clockHour:12,spawns:[[0,.08,0]],parts,lab97:{platform,stations}};
}
