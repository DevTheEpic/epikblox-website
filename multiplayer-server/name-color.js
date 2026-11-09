const colors = ['#ff9898', '#83c9ff', '#98e697', '#ffce7e', '#d9aeff', '#72e0d7',
  '#ffacd4', '#e8db86', '#acd1ff', '#c5efa1', '#ffb08a', '#c2b4ff'];
export function accountNameColor(playerId) {
  return Number.isSafeInteger(playerId) && playerId > 0 ? colors[(playerId - 1) % colors.length] : '#e2e2e2';
}
