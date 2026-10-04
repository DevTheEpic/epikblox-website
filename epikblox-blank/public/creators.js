export const CREATORS = Object.freeze(['gnarpy', 'bustus', 'bob', 'cleetus','blulagamer']);

export function canCreate(username) {
  return typeof username === 'string' && CREATORS.includes(username.trim().toLowerCase());
}
