// Shared by every forum write and read. Raw text is never interpreted as HTML.
// Keep this list explicit and reviewable; normalization handles common evasions.
const terms = [
  'fuck','fucker','fucking','motherfucker','motherfucking','shit','shitty','bullshit',
  'bitch','bitches','bastard','asshole','arsehole','dick','dickhead','cock','cocksucker',
  'cunt','pussy','porn','porno','pornography','hentai','blowjob','handjob','cum',
  'nigger','nigga','faggot','fag','retard','retarded','kys','kill yourself',
  'ass','wtf','stfu','sex','sexy','fuckyou','fuckoff','shithead','dipshit','dumbass','badass','faggot','fagot','fukc','milf',
  'wigger','blowjob','pornhub.com','beeg','reddit','redgifs','discord','chigga','finger','orgasm','orgie','vore','cp','hard candy',
  'doggystyle','2girls1cup','twogirlsonecup','two girls one cup','2 girls 1 cup','vorn','dominantdick','dih','sounding' // This is the worst thing ive ever even heard of, its so bad not even I want to search it up, please PLEASE stay away from this type of stuff.
  // Genuinly do not search some of this stuff up, im not joking, some of this could destroy your brain.
];
const lookalikes = {
  'а':'a','ɑ':'a','α':'a','в':'b','β':'b','с':'c','ϲ':'c','ԁ':'d','е':'e','ε':'e',
  'һ':'h','н':'h','і':'i','ι':'i','ӏ':'i','ı':'i','ј':'j','κ':'k','к':'k','м':'m',
  'ո':'n','п':'n','о':'o','ο':'o','ρ':'p','р':'p','ѕ':'s','τ':'t','т':'t','υ':'u',
  'ν':'v','ѵ':'v','ԝ':'w','х':'x','χ':'x','у':'y','γ':'y','ᴢ':'z',
  '@':'a','4':'a','8':'b','3':'e','9':'g','!':'i','|':'i','0':'o','$':'s','5':'s','7':'t','+':'t'
};
// Keep source offsets through decoding so only the affected words are masked.
function normalizedSource(value) {
  let text=String(value),offsets=Array.from({length:text.length},(_,i)=>({start:i,end:i+1}));
  function decode(pattern,replace) {
    const chunks=[],next=[];let cursor=0;
    for(const match of text.matchAll(pattern)) {
      chunks.push(text.slice(cursor,match.index));next.push(...offsets.slice(cursor,match.index));
      const replacement=replace(match),span={start:offsets[match.index].start,end:offsets[match.index+match[0].length-1].end};
      chunks.push(replacement);for(let i=0;i<replacement.length;i++)next.push(span);
      cursor=match.index+match[0].length;
    }
    chunks.push(text.slice(cursor));next.push(...offsets.slice(cursor));text=chunks.join('');offsets=next;
  }
  for(let i=0;i<3;i++) {
    decode(/&#(?:x([a-f\d]{1,6})|(\d{1,7}));?/gi,m=>{const n=parseInt(m[1]||m[2],m[1]?16:10);return n<=0x10ffff?String.fromCodePoint(n):' ';});
    decode(/(?:%[a-f\d]{2})+/gi,m=>{
      try{return decodeURIComponent(m[0]);}
      catch{return m[0].replace(/%([a-f\d]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));}
    });
    decode(/\\(?:u\{([a-f\d]{1,6})\}|u([a-f\d]{4})|x([a-f\d]{2}))/gi,m=>{const n=parseInt(m[1]||m[2]||m[3],16);return n<=0x10ffff?String.fromCodePoint(n):' ';});
  }
  const output=[],map=[];let index=0;
  for(const character of text) {
    const span={start:offsets[index].start,end:offsets[index+character.length-1].end};
    for(const c of character.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu,'')) {
      const mapped=lookalikes[c]||c;output.push(mapped);for(let i=0;i<mapped.length;i++)map.push(span);
    }
    index+=character.length;
  }
  return {text:output.join(''),map};
}
export const normalizeForumText=value=>normalizedSource(value).text;

const safeWords=new Set((
  'as classic classics classical class classes classroom classrooms classify classification '+
  'grass grasses grassy glass glasses glassy pass passes passed passing passage passages passenger passengers password passwords '+
  'assassin assassins assassination assess assessed assesses assessing assessment assessments asset assets assign assigned assigns assigning assignment assignments '+
  'assist assists assisted assisting assistance assistant assistants associate associates associated association associations '+
  'assemble assembled assembling assembly assume assumes assumed assuming assumption assumptions assure assured assurance '+
  'mass masses massive bass brass compass compassions compassion compassionate embarrass embarrassed embarrassing embarrassment '+
  'hassle hassles embassy ambassador ambassadors Scunthorpe document documents documented documentation documentary cumulative accumulate accumulated accumulation '+
  'cucumber cucumbers circumstance circumstances succumb success successful successor succession suspect suspects suspension '+
  'sexagenarian sextant Sussex Essex Middlesex cocktail cocktails peacock peacocks cockatoo shuttlecock shuttlecocks '+
  'shirt shirts tshirt tshirts shift shifts shifted shifting shifter shifters britches count counts counted counting counter counters country countries county counties '+
  'account accounts accounted accounting accountant accountants push pushes pushed pushing '+
  'boxes fixes axes taxes indexes prefixes suffixes complexes mixes faxes foxes hoaxes waxes '+
  'lagging flagging dragging bragging bagging nagging sagging wagging tagging zigzagging '+
  'vacuum vacuums vacuumed vacuuming circumstantial circumference circumvention succumbed succumbing cockpits cockpit'
).toLowerCase().split(/\s+/));
const reverse=word=>[...word].reverse().join('');
const variants=words=>new Set(words.flatMap(word=>[word.replace(/ /g,''),reverse(word).replace(/ /g,''),word.split(' ').map(reverse).join('')]));
const key=letter=>/[il1]/.test(letter)?'i':letter;
function groupsFor(word) {
  const groups=[];
  for(const c of word){const k=key(c),last=groups.at(-1);if(last?.key===k)last.count++;else groups.push({key:k,count:1});}
  return {spelling:groups.map(g=>g.key).join(''),counts:groups.map(g=>g.count)};
}
const patterns=[...variants(terms)].map(groupsFor);
const disguised=/f[*.#_-]{1,4}c?k|sh[*.#_-]{1,4}t|b[*.#_-]{1,4}tch|n[*.#_-]{1,4}g+(?:er|a)|kc?[*.#_-]{1,4}f|t[*.#_-]{1,4}hs|hct[*.#_-]{1,4}b|(?:re|a)g+[*.#_-]{1,4}n/gu;
const residual=/&#\S*|%[a-f\d]{2}\S*|\\(?:u|x)[a-f\d{]\S*/gi;
// One inserted letter per gap catches noisy spellings without unbounded fuzzy searches.
const noisyPatterns=[...variants(['fuck','shit','bitch','cunt','nigger','nigga','faggot'])]
  .map(word=>{const groups=groupsFor(word);return [...groups.spelling].map((c,i)=>c+'{'+groups.counts[i]+',}').join('[a-z0-9]?');})
  .map(pattern=>new RegExp(pattern,'g'));

function maskWords(raw) {
  const {text,map}=normalizedSource(raw),marks=new Uint8Array(raw.length);
  const starts=new Int32Array(text.length).fill(-1),ends=new Int32Array(text.length),wordStarts=new Int32Array(text.length).fill(-1),wordEnds=new Int32Array(text.length),protectedLetters=new Uint8Array(text.length);
  for(const token of text.matchAll(/\S+/gu)){starts.fill(token.index,token.index,token.index+token[0].length);ends.fill(token.index+token[0].length,token.index,token.index+token[0].length);}
  for(const word of text.matchAll(/[\p{L}\p{N}]+/gu)){const end=word.index+word[0].length;wordStarts.fill(word.index,word.index,end);wordEnds.fill(end,word.index,end);if(safeWords.has(word[0]))protectedLetters.fill(1,word.index,end);}
  function mark(start,end,protect=true) {
    if(protect){
      // A harmless complete word is protected, not arbitrary fragments of an
      // obfuscated word ("as_s"). Do not join the end/start of normal words
      // into a new word either ("as soon", "nice place").
      const sameWord=wordStarts[start]===wordStarts[end-1];
      if(sameWord&&protectedLetters[start])return;
      if(!sameWord&&(wordStarts[start]!==start||wordEnds[end-1]!==end))return;
    }
    start=starts[start]>=0?starts[start]:start;end=ends[end-1]||end;
    if(start<end)marks.fill(1,map[start].start,map[end-1].end);
  }
  // Collapse repeated letters once, retaining their counts and source ranges.
  // Fixed string searches avoid repeated-regex backtracking on long junk inputs.
  const letters=[];let at=0;
  for(const c of text) {
    if(/[\p{L}\p{N}]/u.test(c)) {
      const k=/^[a-z1]$/.test(c)?key(c):'\0',last=letters.at(-1);
      const position={start:at,end:at+c.length};
      if(last?.key===k){last.count++;last.positions.push(position);}
      else letters.push({key:k,count:1,positions:[position]});
    }
    at+=c.length;
  }
  const spelling=letters.map(c=>c.key).join('');
  for(const pattern of patterns)for(let index=spelling.indexOf(pattern.spelling);index!==-1;index=spelling.indexOf(pattern.spelling,index+1)) {
    if(pattern.counts.every((count,i)=>letters[index+i].count>=count)){
      const first=letters[index],last=letters[index+pattern.counts.length-1];
      mark(first.positions[first.count-pattern.counts[0]].start,last.positions[pattern.counts.at(-1)-1].end);
    }
  }
  for(const match of text.matchAll(disguised))mark(match.index,match.index+match[0].length);
  for(const match of text.matchAll(residual))mark(match.index,match.index+match[0].length,false);
  for(const word of text.matchAll(/[a-z0-9]+/g)) {
    if(safeWords.has(word[0]))continue;
    // Preserve repeated-letter counts: collapsing "gg" to "g" made the
    // reversed noisy slur pattern incorrectly match innocent "again".
    const spelling=[...word[0]].map(key).join('');
    for(const pattern of noisyPatterns)for(const match of spelling.matchAll(pattern))mark(word.index+match.index,word.index+match.index+match[0].length);
  }
  let result='';for(let i=0;i<raw.length;i++)result+=marks[i]?'#':raw[i];return result;
}
export function filteredForumText(value) {
  let text=String(value);
  // Masking can expose another spaced spelling. Stabilize within a fixed budget
  // so stored forum text, read-time filtering and live chat agree.
  for(let i=0;i<3;i++){const next=maskWords(text);if(next===text)return text;text=next;}
  return maskWords(text)===text?text:text.replace(/\S/gu,'#');
}
export const forumTextAllowed=value=>filteredForumText(value)===String(value);
