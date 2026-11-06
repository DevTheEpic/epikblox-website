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
