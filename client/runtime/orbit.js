export const RADIANS_PER_PIXEL = 0.003;

export function orbitCamera(camera, controls, yaw, pitch, {firstPerson = false} = {}) {
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || (!yaw && !pitch)) return false;
  const target = controls.target;
  const x = camera.position.x - target.x;
  const y = camera.position.y - target.y;
  const z = camera.position.z - target.z;
  const radius = Math.hypot(x, y, z);
  if (!Number.isFinite(radius) || radius < 1e-8) return false;
  const theta = Math.atan2(x, z) + yaw;
  const min = Math.max(1e-6, controls.minPolarAngle ?? 0, firstPerson ? 0.09 : 0);
  const max = Math.min(Math.PI - 1e-6, controls.maxPolarAngle ?? Math.PI, firstPerson ? Math.PI - 0.09 : Math.PI);
  const phi = Math.max(min, Math.min(max, Math.acos(Math.max(-1, Math.min(1, y / radius))) + pitch));
  const horizontal = radius * Math.sin(phi);
  camera.position.set(target.x + horizontal * Math.sin(theta), target.y + radius * Math.cos(phi), target.z + horizontal * Math.cos(theta));
  controls.update();
  return true;
}

export function zoomCamera(camera, controls, factor) {
  if (!controls.enabled || !Number.isFinite(factor) || factor <= 0 || factor === 1) return;
  const offset = camera.position.clone().sub(controls.target);
  const current = offset.length();
  let distance = current * factor;
  if (current <= 0.7 && factor > 1) distance = 3;
  else if (current > 0.7 && factor < 1 && distance < 1.5) distance = controls.minDistance;
  distance = Math.min(controls.maxDistance, Math.max(controls.minDistance, distance));
  if (!Number.isFinite(distance)) return;
  if (current < 1e-6) offset.set(0, 0, -1);
  camera.position.copy(controls.target).add(offset.setLength(distance));
  controls.update();
}
