import {Spherical,Vector3} from 'three';

const ARROWS=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);

export function attachArrowCamera(camera,controls,{speed=2.2,minPhi=0.09}={}) {
  const held=new Set();
  const offset=new Vector3();
  const orbit=new Spherical();
  let frame=0;
  let last=performance.now();

  function typing(event) {
    return /INPUT|TEXTAREA|SELECT|BUTTON/.test(event.target.tagName)||event.target.isContentEditable;
  }

  function onKeyDown(event) {
    if(event.defaultPrevented||!controls.enabled||!ARROWS.has(event.code)||typing(event))return;
    event.preventDefault();
    held.add(event.code);
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  function onBlur() {
    held.clear();
  }

  function tick(now) {
    frame=requestAnimationFrame(tick);
    const dt=Math.min(0.05,(now-last)/1000);
    last=now;
    if(!controls.enabled){held.clear();return;}if(!held.size)return;

    const turn=Number(held.has('ArrowLeft'))-Number(held.has('ArrowRight'));
    const tilt=Number(held.has('ArrowUp'))-Number(held.has('ArrowDown'));
    if(!turn&&!tilt)return;

    orbit.setFromVector3(offset.copy(camera.position).sub(controls.target));
    orbit.theta+=turn*speed*dt;
    orbit.phi=Math.min(Math.PI-minPhi,Math.max(minPhi,orbit.phi+tilt*speed*dt));
    camera.position.copy(controls.target).add(offset.setFromSpherical(orbit));
    controls.update();
  }

  addEventListener('keydown',onKeyDown);
  addEventListener('keyup',onKeyUp);
  addEventListener('blur',onBlur);
  frame=requestAnimationFrame(tick);

  return ()=>{
    cancelAnimationFrame(frame);
    removeEventListener('keydown',onKeyDown);
    removeEventListener('keyup',onKeyUp);
    removeEventListener('blur',onBlur);
    held.clear();
  };
}
