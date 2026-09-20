const badges = new Map([
  ['gnarpy', {src: '/assets/badges/gnarpy.png', title: 'Gnarpy'}]
]);

export function badgeFor(username) {
  if (typeof username !== 'string') return null;
  return badges.get(username.trim().toLowerCase()) ?? null;
}
