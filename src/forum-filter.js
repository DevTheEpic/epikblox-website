// Shared by every forum write and read. Raw text is never interpreted as HTML.
// Keep this list explicit and reviewable; normalization handles common evasions.
const terms = [
  'fuck','fucker','fucking','motherfucker','motherfucking','shit','shitty','bullshit',
  'bitch','bitches','bastard','asshole','arsehole','dick','dickhead','cock','cocksucker',
  'cunt','pussy','porn','porno','pornography','hentai','blowjob','handjob','cum',
  'nigger','nigga','faggot','fag','retard','retarded','kys','kill yourself',
  'ass','wtf','stfu','sex','sexy','fuckyou','fuckoff','shithead','dipshit','dumbass','badass'
];
const lookalikes = {
  'а':'a','ɑ':'a','α':'a','в':'b','β':'b','с':'c','ϲ':'c','ԁ':'d','е':'e','ε':'e',
  'һ':'h','н':'h','і':'i','ι':'i','ӏ':'i','ı':'i','ј':'j','κ':'k','к':'k','м':'m',
  'ո':'n','п':'n','о':'o','ο':'o','ρ':'p','р':'p','ѕ':'s','τ':'t','т':'t','υ':'u',
  'ν':'v','ѵ':'v','ԝ':'w','х':'x','χ':'x','у':'y','γ':'y','ᴢ':'z',
  '@':'a','4':'a','8':'b','3':'e','9':'g','!':'i','|':'i','0':'o','$':'s','5':'s','7':'t','+':'t'
};
export function normalizeForumText(value) {
  let text=String(value);
  // Decode a bounded number of layers. Reject residual encoded letter escapes
  // in the validator rather than allowing arbitrarily nested encodings.
  for(let i=0;i<3;i++) {
    text=text.replace(/&#(?:x([a-f\d]{1,6})|(\d{1,7}));?/gi,(_,hex,dec)=>{
      const n=parseInt(hex||dec,hex?16:10);return n<=0x10ffff?String.fromCodePoint(n):' ';
    }).replace(/%([a-f\d]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))
      .replace(/\\(?:u\{([a-f\d]{1,6})\}|u([a-f\d]{4})|x([a-f\d]{2}))/gi,(_,a,b,c)=>{
        const n=parseInt(a||b||c,16);return n<=0x10ffff?String.fromCodePoint(n):' ';
      });
  }
  text=text.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu,'');
  return [...text].map(c=>lookalikes[c]||c).join('');
}
const gap='[^\\p{L}\\p{N}]*';
const letter=c=>c==='i'||c==='l'?'[il1]+':c+'+';
const patterns=terms.map(term=>new RegExp('(?<![\\p{L}\\p{N}])'+
  [...term.replace(/ /g,'')].map(letter).join(gap)+'(?:'+gap+'s+)?(?![\\p{L}\\p{N}])','u'));
const masked=/\b(?:f[*.#_-]{1,4}k|sh[*.#_-]{1,4}t|b[*.#_-]{1,4}tch|n[*.#_-]{1,4}g(?:er|a))\b/i;
export function forumTextAllowed(value) {
  const raw=String(value),text=normalizeForumText(raw);
  if(/&#|%[a-f\d]{2}|\\(?:u|x)[a-f\d{]/i.test(text))return false;
  return !masked.test(raw)&&!patterns.some(pattern=>pattern.test(text));
}
export const filteredForumText=value=>forumTextAllowed(value)?value:'[Removed by the forum filter.]';
