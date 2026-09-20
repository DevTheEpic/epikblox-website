const limits = new Map([
  ['doomspire', new Map([
    ['gnarpy', 0],
    ['vizarrd', 0.5],
    ['classicisbetter', 0.5]
  ])]
]);

export function cooldownFor(gameId, username, seconds) {
  if (typeof username !== 'string') return seconds;
  const limit = limits.get(gameId)?.get(username.trim().toLowerCase());
  return limit === undefined ? seconds : Math.min(seconds, limit);
}
