export const CREATORS = Object.freeze(['gnarpy', 'bustus', 'bob', 'cleetus']);

export function canCreate(username) {
  return typeof username === 'string' && CREATORS.includes(username.trim().toLowerCase());
}
