const badges = new Map([
  ['gnarpy', {src: '/assets/badges/gnarpy.png', title: 'Gnarpy'}],
  ['bustus', {src: '/assets/badges/bustus.png', title: 'Bustus'}],
  ['classicisbetter', {src: '/assets/badges/classicisbetter.webp', title: 'ClassicIsBetter'}]
]);

export function badgeFor(username) {
  if (typeof username !== 'string') return null;
  return badges.get(username.trim().toLowerCase()) ?? null;
}
