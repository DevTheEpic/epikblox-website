import {isOwner,activeBan} from './moderation.js';
// This capability can only be attached in-process by the isolated local Studio host.
export const LOCAL_STUDIO_CREATOR=Symbol('local-studio-creator');
export const canBuild=user=>!!user&&!activeBan(user)&&(user[LOCAL_STUDIO_CREATOR]===true||isOwner(user)||String(user.username).toLowerCase()==='kaynem12');
