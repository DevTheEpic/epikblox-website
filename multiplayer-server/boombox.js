export const BOOMBOX_SLOT = 11;

const owners = new Set(['gnarpy', 'bob', 'bustus', 'bigmanjones']);

export function canUseBoombox(username) {
  return typeof username === 'string' && owners.has(username.trim().toLowerCase());
}

export function isSongId(value) {
  return typeof value === 'string' && /^[a-z0-9-]{1,40}$/.test(value);
}

export function boomboxStatus(player, time) {
  const state = player.boombox;
  if (!state) return {};

  return {
    boombox: {
      song: state.song,
      n: state.n,
      loop: state.loop,
      age: Math.round(Math.max(0, time - state.startedAt) * 10) / 10
    }
  };
}
