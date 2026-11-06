const base='/api/gameplay-lab97',panel=document.querySelector('#lab97'),status=document.querySelector('#status97'),station=document.querySelector('#station97'),reset=document.querySelector('#reset97');
let game,timer;
try{
 const response=await fetch(base+'/terrain106/session',{cache:'no-store'});if(!response.ok)throw Error(await response.text());
 const {user,map}=await response.json(),{startGame}=await import(base+'/client.js?mode=baseline');
 game=await startGame({user,map,gameId:'terrain-checkpoint106',game:{id:'terrain-checkpoint106',name:'Terrain checkpoint',tools:[]}});
 const spots=[{name:'Spawn and hills',p:map.spawns[0]},{name:'Lake shore',p:[-18,10,25]},{name:'Underwater',p:[28,-9,22]}];
 spots.forEach((s,i)=>station.add(new Option(s.name,String(i))));
 function go(){const p=spots[Number(station.value)].p;game.lab97.resetInput();game.physics.place(game.mine,p);game.local.root.position.fromArray(p);game.controls.target.set(p[0],p[1]+4,p[2]);game.camera.position.set(p[0],p[1]+7,p[2]+12);game.controls.update();game.canvas.focus();}
 station.disabled=reset.disabled=false;station.addEventListener('change',go);reset.addEventListener('click',go);
 panel.addEventListener('pointerdown',()=>game.lab97.resetInput());panel.addEventListener('focusin',()=>game.lab97.resetInput());
 game.canvas.tabIndex=0;status.textContent='Ready. The new ground and local collisions use the same map.';
 timer=setInterval(()=>{document.querySelector('#metrics97').textContent=game.scene.userData.underwater106?'Camera underwater':'Camera above water';},250);
 go();if(matchMedia('(max-width:600px),(max-height:500px)').matches)panel.firstElementChild.open=false;
 window.epikTerrain106={game,map,go};
}catch(error){status.textContent=error.message;console.error(error);}
addEventListener('pagehide',()=>{clearInterval(timer);game?.dispose();},{once:true});
