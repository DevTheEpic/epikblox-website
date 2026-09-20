const exempt = new Map([
  ['doomspire', new Set(['gnarpy'])]
]);

export function noCooldown(gameId, username) {
  return typeof username === 'string' && (exempt.get(gameId)?.has(username.trim().toLowerCase()) ?? false);
}
