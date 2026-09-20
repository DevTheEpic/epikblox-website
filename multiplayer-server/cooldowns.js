// Account names and administrative roles never change gameplay cooldowns.
export function cooldownFor(_gameId, _username, seconds) {
  return seconds;
}
