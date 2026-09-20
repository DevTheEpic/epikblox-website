const limits = new Map([
  ['doomspire', new Map([
    ['gnarpy', 0],
    ['fox', 0.5], // 0.5?
    ['vizarrd', 0.25],
    ['classicisbetter', 0.25],
    ['Bob', 0.15]
  ])]
]);

export function cooldownFor(gameId, username, seconds) {
  if (typeof username !== 'string') return seconds;
  const limit = limits.get(gameId)?.get(username.trim().toLowerCase());
  return limit === undefined ? seconds : Math.min(seconds, limit);
}
