const MARKER='/* Epik game console and typography 73 */\n';

// Preserve the deployed engine; expose its existing F9 console and replace
// only the known font declarations and chat module URL.
export function patchGameClient73(source){
 if(source.startsWith(MARKER))return {source,consoleReady:true};
 function once(regex,replace,label){
  const matches=[...source.matchAll(regex)];
  if(matches.length!==1)throw Error(label+' signature mismatch ('+matches.length+')');
  source=source.replace(regex,replace);
 }
 once(/element:([\w$]+),menu:([\w$]+),notify:([\w$]+)\.notify,log:\3\.log,tick:\3\.tick/g,
  (_,root,menu,widgets)=>`element:${root},menu:${menu},showConsole:${widgets}.showConsole,notify:${widgets}.notify,log:${widgets}.log,tick:${widgets}.tick`,'Console API');
 once(/import\("\/safechat\.js\?v=\d+"\)/g,'import("/safechat.js?v=73")','Chat module');
 once(/@font-face\{font-family:EpikFont;src:url\('\/font\.ttf'\)\}/g,'','Legacy game font');
 const fonts=[...source.matchAll(/\bEpikFont\b|\bComic Sans(?: MS)?\b/gi)];
 if(fonts.length<1||fonts.length>24)throw Error('Game font signature mismatch');
 // Arial is always available for canvas nameplates, including before webfonts load.
 source=source.replace(/\bEpikFont\b|\bComic Sans(?: MS)?\b/gi,'Arial');
 return {source:MARKER+source,consoleReady:true,fontReplacements:fonts.length};
}
