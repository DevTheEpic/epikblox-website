export const FIRST_PERSON_DISTANCE=0.7;
const ENTER_DISTANCE=1.5;
const EXIT_DISTANCE=3;

export function isFirstPerson(camera,controls) {
  return camera.position.distanceTo(controls.target)<=FIRST_PERSON_DISTANCE;
}

export function zoomDistance(distance,factor,min,max) {
  let next=distance*factor;
  if(distance<=FIRST_PERSON_DISTANCE&&factor>1)next=EXIT_DISTANCE;
  else if(distance>FIRST_PERSON_DISTANCE&&factor<1&&next<ENTER_DISTANCE)next=min;
  return Math.min(max,Math.max(min,next));
}

export function createCrosshair(doc=document) {
  const crosshair=doc.createElement('div');
  crosshair.id='first-person-crosshair';crosshair.hidden=true;crosshair.setAttribute('aria-hidden','true');
  crosshair.style.cssText='position:fixed;left:50%;top:50%;width:20px;height:20px;margin:-10px 0 0 -10px;pointer-events:none;z-index:9;'+
    'background:linear-gradient(#fff,#fff) center/2px 100% no-repeat,linear-gradient(#fff,#fff) center/100% 2px no-repeat;'+
    'filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000)';
  doc.body.append(crosshair);
  return crosshair;
}
