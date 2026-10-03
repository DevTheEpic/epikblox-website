import {badgeFor} from './player-badges.js';

export const EPIKCOLA_SLOT=12;
export const COLA_DRINK_SECONDS=3;
export const COLA_HEAL_AMOUNT=20;
// The same badge registry drives the player list and both sides of tool access.
export const canUseEpikCola=name=>Boolean(badgeFor(name));

// Original Bloxy Cola Tool.Grip values (Roblox asset 10472779).
export const COLA_GRIPS=Object.freeze({
  hold:{position:[.03,0,0],right:[.217,0,-.976],up:[0,1,0],forward:[-.976,0,-.217]},
  drink:{position:[1.5,-.5,.3],right:[1,0,0],up:[0,.651,-.759],forward:[0,-.759,-.651]}
});
