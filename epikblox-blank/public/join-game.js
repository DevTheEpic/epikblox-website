// Keep the static loading screen useful even when a game dependency cannot load.
import('./game.js?v=18').catch(error=>{
  console.error(error);
  window.epikLoading?.fail('Game files could not load. Check your connection, then retry.');
});
