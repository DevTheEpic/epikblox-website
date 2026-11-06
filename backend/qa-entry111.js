export {EpikRooms111} from './rooms111.js';
import {gameService111} from './rooms111.js';
export default {fetch(request,env){return gameService111(env).fetch(request);}};
