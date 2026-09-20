// Account names and administrative roles never change gameplay cooldowns.
export function cooldownFor(_gameId, _username, seconds) {
  return seconds;
}
export const COOLDOWN_SCALE_MIN = 0.1;
export const COOLDOWN_SCALE_MAX = 10;
export const COOLDOWN_FLOOR = 0.05;
export function cooldownScaleOf(player) {
  const scale = player?.cooldownScale;
  if (!Number.isFinite(scale)) return 1;
  return Math.min(COOLDOWN_SCALE_MAX, Math.max(COOLDOWN_SCALE_MIN, scale));
}
