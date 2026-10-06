import {isOwner,activeBan} from './moderation.js';
export const canBuild=user=>!!user&&!activeBan(user)&&(isOwner(user)||String(user.username).toLowerCase()==='kaynem12');
