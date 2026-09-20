"""Create a self-contained, single-player edition from the current game sources."""
from pathlib import Path
import html
import json
import re
import shutil

root = Path(__file__).resolve().parent
repo = root.parent
build = root / 'build'
source = build / 'web-source'
www = build / 'offline-assets' / 'www'
for path in (source, www):
    if path.exists():
        shutil.rmtree(path)
    path.mkdir(parents=True)
public = repo / 'dist'
for name in ('src', 'assets/2008', 'textures', 'maps', 'img'):
    shutil.copytree(public / name, www / name)
for name in ('map.json', 'avatar-hulls.json', 'font.ttf', 'EpicBloxLogo.png', 'classic-loading.css', 'classic-loading.js'):
    shutil.copyfile(public / name, www / name)
for file in (repo / 'epikblox-blank/public').glob('*.js'):
    shutil.copyfile(file, source / file.name)
for name in ('combat', 'place-behaviors', 'classic-2008-behaviors', 'building-tools', 'cooldowns'):
    shutil.copyfile(repo / 'multiplayer-server' / (name + '.js'), source / (name + '.js'))

code = (source / 'game.js').read_text()
def replace(old, new):
    global code
    assert code.count(old) == 1, ('Source changed: expected one match', old[:80])
    code = code.replace(old, new, 1)
def between(start, end, replacement):
    global code
    a = code.index(start)
    b = code.index(end, a)
    code = code[:a] + replacement + code[b:]

code = "import {Combat} from './combat.js';\n" + code
between("  const response=await fetch('/api/me'", '  const scene=', "  const user={username:'Player',data:{avatarMaterial:'normal'}};\n\n")
replace("'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.19.0/+esm'", "'@dimforge/rapier3d-compat'")
replace('const physics=new Physics(R,mapData,{authoritative:false});', 'const physics=new Physics(R,mapData,{authoritative:true});')
replace('  const unlockAudio=()=>{', '  const unlockAudio=()=>{\n    if(!document.getElementById(\'offline-menu\').hidden)return;')
between('  let socket=null;', '  const combatView=', "  const selfId='local';\n  let joined=true,paused=false;\n  let sequence=0;\n")
between('  function sendTool(message)', '  const aimRay=', '  function sendTool(message){if(!paused)combat.command(offlinePlayer,message);}\n')
between('  function worldState(', '  const target=new T.Vector3();', '''  const visualOffset=new T.Vector3();
  const oldPosition=player.position.clone();
  const oldRotation=new T.Quaternion();
  const offlinePlayer={id:selfId,name:user.username,colors:defaults,material:'normal',actor:mine};
  const combat=new Combat(physics,new Map([[selfId,offlinePlayer]]),handleCombat,{clock:()=>physics.time});
  combat.add(offlinePlayer);
  function synchronizePosition(){
    const before=player.position.clone();
    oldPosition.copy(body.translation());oldRotation.copy(body.rotation());
    player.position.copy(body.translation());player.quaternion.copy(body.rotation());
    const delta=player.position.clone().sub(before);
    camera.position.add(delta);controls.target.add(delta);visualOffset.set(0,0,0);
  }
  function handleCombat(data){
    if(data.op==='map-reset'){
      mapView.reset();combatView.reset();synchronizePosition();
    }else if(data.op==='death'){
      combatView.message(data);local.dead=true;local.root.visible=false;
      local.tool?.removeFromParent();local.tool=null;local.toolSlot=0;
    }else if(data.op==='respawn'||data.op==='teleport')synchronizePosition();
    else combatView.message(data);
  }
  let visualStatus='';
  function status(){
    const data={id:selfId,name:offlinePlayer.name,colors:defaults,material:'normal',...combat.status(offlinePlayer)};
    // Update the DOM only when visible state changes, not on every animation frame.
    const key=JSON.stringify({...data,reload:Math.ceil(data.reload*10)});
    if(key!==visualStatus){updateStatus(local,data);visualStatus=key;}
  }
  status();
  const menu=document.getElementById('offline-menu');
  function showMenu(show){
    paused=show;resetInput();menu.hidden=!show;remaining=0;previous=performance.now();
    if(show)for(const sound of Object.values(local.sounds))if(sound.isPlaying)sound.stop();
    (show?listener.context.suspend():listener.context.resume()).catch(()=>{});
  }
  document.getElementById('leave').addEventListener('click',()=>showMenu(true));
  document.getElementById('resume').addEventListener('click',()=>showMenu(false));
  document.getElementById('restart-map').addEventListener('click',()=>location.reload());
  addEventListener('keydown',event=>{if(event.code==='Escape')showMenu(!paused);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)showMenu(true);});
  addEventListener('pagehide',()=>{
    joined=false;renderer.setAnimationLoop(null);removeTapControls();removeRightDragCamera();
    extras.destroy();combatView.reset();mobile.reset();
    for(const sound of Object.values(local.sounds))if(sound.isPlaying)sound.stop();
    listener.context.suspend().catch(()=>{});physics.dispose();renderer.dispose();
  });

''')
replace('    if(document.hidden) {\n      remaining=0;', '    if(document.hidden||paused) {\n      remaining=0;')
replace('      physics.step();', '      physics.step();\n      combat.tick();')
between('      if(joined) {\n        pending.push', '    visualOffset.multiplyScalar', '''    }
    status();
    mapView.apply(physics.parts.snapshot());
    combatView.states([...combat.projectiles.values()].map(p=>combat.projectileState(p)));
    const placeHint=combat.place.hint();
    if(hint.textContent!==placeHint){hint.textContent=placeHint;hint.style.display=placeHint?'block':'none';}

''')
between("  import('/safechat.js", "  loading?.stage('Preparing the game...');", '')
replace('  connect();', '  requestAnimationFrame(()=>requestAnimationFrame(()=>loading?.ready()));')
replace("main().catch(error=>{console.error(error);loading?.fail(error.message||'The game could not start. Please retry.');});", "main().catch(error=>{console.error(error);loading?.fail(error.message||'The game could not start. Please retry.');});")
assert all(term not in code for term in ('new WebSocket', '/api/', 'pending.push', 'history.set'))
(source / 'game.js').write_text(code)
for file in source.glob('*.js'):
    text = file.read_text()
    text = re.sub(r"(['\"])(\./[^'\"]+\.js)\?v=\d+\1", lambda m: m[1]+m[2]+m[1], text)
    file.write_text(text)
(source / 'entry.js').write_text('''// Android 9 can run current WebView; fill the one newer abort helper locally.
if(!AbortSignal.timeout)AbortSignal.timeout=milliseconds=>{
  const controller=new AbortController();setTimeout(()=>controller.abort(),milliseconds);return controller.signal;
};
import './game.js';
''')

games = [
    ('crossroads', 'Crossroads', 'Explore the classic map and try its four tools.'),
    ('doomspire', 'DoomSpire and Towers', 'Climb, build, and knock down the towers.'),
    ('fencing', 'Fencing', 'Explore the arenas and practice with your sword.'),
    ('midnight-sword-fight', 'Midnight Sword Fight', 'Watch your step on the disappearing bridge.'),
    ('speeding-wall', 'Be Crushed by a Speeding Wall!', 'Press a green button, then find cover.'),
    ('moon-falling', 'OH NOES! The moon is falling!', 'Explore while the moon falls toward the world.')
]
csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none';"
cards = ''.join(f'<article><h2>{html.escape(name)}</h2><p>{html.escape(description)}</p><a class="play" href="/play.html?game={slug}">Play</a></article>' for slug, name, description in games)
style = '''*{box-sizing:border-box}body{margin:0;background:#e5e5e5;color:#111;font:16px Arial,sans-serif}header{background:#f7f7f7;border-bottom:3px solid #264f85;padding:20px;text-align:center}header img{width:340px;max-width:95%;height:auto;object-fit:contain}nav{background:#3067a4;color:white;text-align:center;padding:12px;font-weight:bold}main{max-width:1000px;margin:auto;padding:16px}.intro{text-align:center;line-height:1.5}.games{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}article{background:white;border:1px solid #777;padding:18px;display:flex;flex-direction:column}h2{font-size:21px;margin:0 0 12px}article p{line-height:1.45;flex:1}.play,button{display:inline-block;min-height:48px;padding:12px 24px;background:#8bcd38;border:2px solid #325219;font:bold 18px Arial;color:#142407;text-decoration:none;text-align:center;cursor:pointer}footer{padding:25px;text-align:center;font-size:13px}a{color:#164a80}.overlay{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:#a7c9e5dd;padding:18px}.overlay[hidden]{display:none}.panel{background:#f5f5f5;border:3px solid #333;padding:24px;max-width:500px;text-align:center}.panel button,.panel a{display:block;margin:10px auto}.panel p{line-height:1.4}'''
(www / 'offline.css').write_text(style)
(www / 'index.html').write_text(f'''<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="{csp}"><link rel="stylesheet" href="/offline.css"><title>EpikBlox Offline</title></head><body><header><img src="/EpicBloxLogo.png" alt="EpikBlox"></header><nav>Offline Games</nav><main><p class="intro">Six games, ready without internet.<br>Single-player · No account needed · Touch controls included</p><div class="games">{cards}</div><p class="intro">For other players, accounts, and chat, use EpikBlox Online.<br>Offline sessions reset when you leave a game.</p></main><footer><a href="/licenses.html">Credits and licenses</a></footer></body></html>''')

page = (repo / 'epikblox-blank/public/play/test').read_text()
page = re.sub(r'<script type="importmap">.*?</script>', '', page, flags=re.S)
page = page.replace('<head>', '<head>\n<meta http-equiv="Content-Security-Policy" content="'+csp+'">\n<link rel="stylesheet" href="/offline.css">')
page = page.replace('<link rel="icon" href="/Epic.ico">', '')
page = page.replace('href="/games/"', 'href="/"')
page = page.replace('<a id="leave" href="/games">Leave</a>', '<button id="leave" type="button">Menu</button>')
page = page.replace('<script type="module" src="/join-game.js?v=1"></script>', '''<section id="offline-menu" class="overlay" hidden><div class="panel"><h1>Paused</h1><button id="resume">Resume</button><button id="restart-map">Restart game</button><a class="play" href="/">Back to Games</a><p>Drag to look · Pinch to zoom<br>Use the arrow pad and jump button to move.<br>Tap a tool, then tap the world to use it.</p></div></section>
<script src="/start.js" defer></script>''')
(www / 'play.html').write_text(page)
(www / 'start.js').write_text('''const selected=new URLSearchParams(location.search).get('game')||'crossroads';
const names=''' + json.dumps({slug: name for slug, name, description in games}) + ''';
if(!Object.hasOwn(names,selected)){location.replace('/');}
else {
  document.body.dataset.game=selected;document.title='EpikBlox Offline — '+names[selected];
  const probe=document.createElement('canvas'),gl=probe.getContext('webgl2');
  if(!gl||typeof WebAssembly==='undefined')window.epikLoading.fail('This device needs WebGL 2 and WebAssembly. Update Android System WebView and Chrome, then reopen EpikBlox.');
  else {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const script=document.createElement('script');script.src='/offline-game.js';
    script.onerror=()=>window.epikLoading.fail('The included game files could not load. Reinstall the offline APK and retry.');
    document.body.append(script);
  }
}
''')
# No mention of a remote server in the offline loading timeout.
loading = (www / 'classic-loading.js').read_text().replace('The game server may be starting.', 'Your device is still preparing the world.').replace('Connecting to the game...', 'Loading the game...')
(www / 'classic-loading.js').write_text(loading)
licenses = []
for title, file in [('EpikBlox', repo / 'License'), ('Three.js', repo / 'node_modules/three/LICENSE')]:
    licenses.append('<h2>'+title+'</h2><pre>'+html.escape(file.read_text())+'</pre>')
apache = Path('/usr/share/common-licenses/Apache-2.0')
licenses.append('<h2>Rapier 0.19.0 — Copyright 2020 Dimforge</h2><pre>'+html.escape(apache.read_text())+'</pre>')
(www / 'licenses.html').write_text('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Credits</title><style>body{font:16px Arial;margin:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><a href="/">Back to Games</a><h1>EpikBlox Offline</h1><p>Classic Roblox game assets and original game authors retain their respective rights. Place provenance and script mappings are included with the project source. The offline edition runs the project’s JavaScript equivalents of those scripts; it does not include other players.</p>'+''.join(licenses)+'</html>')
print('Prepared all six offline games from current sources.')
