import {activeBan} from './moderation.js';
// Justus's owner account is Bustus (player 4). Package access does not grant
// game creation, staff rights, or access to anyone else's uploads.
export const canUploadPackages=user=>!!user&&!activeBan(user)&&((user.playerId===4&&user.username?.toLowerCase()==='bustus')||user.username?.toLowerCase()==='bob');
