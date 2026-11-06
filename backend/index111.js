export {EpikRooms111} from './rooms111.js';
import {gameService111} from './rooms111.js';
export default {fetch(request,env){const url=new URL(request.url);if(url.pathname==='/'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket'){url.pathname='/socket';request=new Request(url,request);}return gameService111(env).fetch(request);}};
