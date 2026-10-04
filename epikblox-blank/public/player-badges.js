const badges = new Map([
  ['gnarpy', {src: '/assets/badges/gnarpy.png', title: 'Gnarpy'}],
  ['bustus', {src: '/assets/badges/bustus.png', title: 'Bustus'}],
  ['classicisbetter', {src: '/assets/badges/classicisbetter.webp', title: 'ClassicIsBetter'}],
  ['vizarrd', {src: '/assets/badges/vizarrd.png', title: 'Vizarrd'}],
  ['bob', {src: '/assets/badges/Bob.gif', title: 'Bob'}],
  ['fox', {src: '/assets/badges/roxy fox.png', title: 'Fox'}],
  ['kodi', {src: '/assets/badges/Kodi.gif', title: 'Kodi'}],
  ['cleetus', {src: '/assets/badges/cleetus.png', title: 'Cleetus'}],
  ['bigmanjones', {src: '/assets/badges/Clashnewbme.png', title: 'Clashnewbme'}]
]);

export function badgeFor(username) {
  if (typeof username !== 'string') return null;
  return badges.get(username.trim().toLowerCase()) ?? null;
}
