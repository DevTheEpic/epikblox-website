import {launchLink111} from './app-launch111.js';
// Website server selection launches the client directly, without consuming a game seat or loading the engine.
export function showServerJoin({serverId,href}){const destination=new URL(href,location.origin);destination.searchParams.set('serverId',serverId);const launch=launchLink111(destination.href,location.origin);if(launch)location.assign(launch);}
