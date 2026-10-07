// Deliberately includes substrings: the owner requested "bot" anywhere.
export const botNamePattern=/bot|^(?:user|bought)[0-9]+$/i;
export const isBotName=name=>typeof name==='string'&&botNamePattern.test(name);
export const isBotPolicyBanned=user=>isBotName(user?.username)&&user?.moderation?.botNameApproved!==true;
export const botNameBan=Object.freeze({reason:'Bot account',note:'This username matches the bot account rule.',issuedAt:new Date('2026-10-05T00:00:00Z'),expiresAt:null,policy:'bot-name'});
