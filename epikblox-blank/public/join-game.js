// The same engine runs official games, player places, and Build.
import('./game.js?v=admin-tools-19').then(({startGame})=>startGame()).catch(error=>{console.error(error);window.epikLoading?.fail(error.message||'Game files could not load. Please retry.');});
