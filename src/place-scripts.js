// Place scripts are a bounded event language. Neither source nor values are evaluated as JS.
const MAX_SCRIPTS = 16;
const MAX_STATEMENTS = 64;
const MAX_SOURCE_BYTES = 4096;
const MAX_TOTAL_BYTES = 16384;
const serverStatement = /^on (PlayerAdded|PlayerRemoving)(?: if players == (0|[1-9]|1[0-9]|20))? set ([a-zA-Z0-9_-]{1,64})\.Color = "(#[a-fA-F0-9]{6})"$/;
const clientStatement = /^on LocalPlayerAdded show ("(?:[^"\\]|\\.)*")$/;
const bytes = new TextEncoder();

function parsePlaceScripts(value, parts) {
  const scripts = [], server = [], client = [];
  if (value === undefined) return {scripts, server, client};
  if (!Array.isArray(value) || value.length > MAX_SCRIPTS)
    throw Error('A place supports up to 16 scripts.');
  const partIds = new Set(parts.map(part => part.id));
  const ids = new Set(partIds);
  let totalBytes = 0;
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.id) || ids.has(item.id))
      throw Error('Invalid or duplicate script ID.');
    ids.add(item.id);
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 60 || !item.name.isWellFormed())
      throw Error('A script needs a name of 1 to 60 characters.');
    const {id, context} = item, name = item.name.trim();
    if (context !== 'server' && context !== 'client') throw Error(name + ': invalid script context.');
    if (typeof item.source !== 'string' || item.source.length > MAX_SOURCE_BYTES || !item.source.isWellFormed())
      throw Error(name + ': source exceeds 4096 bytes or is invalid.');
    const source = item.source.replace(/\r\n?/g, '\n');
    const size = bytes.encode(source).length;
    totalBytes += size;
    if (size > MAX_SOURCE_BYTES || totalBytes > MAX_TOTAL_BYTES) throw Error(name + ': script source limit exceeded.');
    for (const [i, raw] of source.split('\n').entries()) {
      const line = raw.trim();
      if (!line || line.startsWith('//')) continue;
      const fail = reason => { throw Error(name + ', line ' + (i + 1) + ': ' + reason); };
      if (server.length + client.length >= MAX_STATEMENTS) fail('a place supports up to 64 statements.');
      if (context === 'server') {
        const match = serverStatement.exec(line);
        if (!match) fail('expected a PlayerAdded or PlayerRemoving color statement.');
        const [, event, count, target, color] = match;
        if (!partIds.has(target)) fail('unknown part "' + target + '".');
        server.push({event, target, color: color.toLowerCase(), count: count === undefined ? null : Number(count)});
      } else {
        const match = clientStatement.exec(line);
        if (!match) fail('expected on LocalPlayerAdded show "message".');
        let text;
        try { text = JSON.parse(match[1]); } catch { fail('invalid quoted message.'); }
        if (!text.length || text.length > 160 || !text.isWellFormed() || /[\u0000-\u001f\u007f]/.test(text))
          fail('use a 1 to 160 character message without control characters.');
        client.push({event: 'LocalPlayerAdded', op: 'show', text});
      }
    }
    scripts.push({id, name, context, source});
  }
  return {scripts, server, client};
}

export function cleanPlaceScripts(value, parts) {
  return parsePlaceScripts(value, parts).scripts;
}

export function compilePlaceScripts(value, parts) {
  const {server, client} = parsePlaceScripts(value, parts);
  return {server, client};
}
