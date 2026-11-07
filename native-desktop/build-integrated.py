"""Build the single-window Win32/WebView2 client using the preserved Electron gameplay."""
import argparse,hashlib,json,os,shutil,subprocess,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent;project=root.parent
p=argparse.ArgumentParser();p.add_argument('--toolchain',type=Path,required=True);p.add_argument('--loader',type=Path,required=True);p.add_argument('--runtime',type=Path,required=True);p.add_argument('--bootstrapper',type=Path,required=True);p.add_argument('--runtime-sha256',default='dccc52de28d8df2ee22d2062424f8c563070d95d8ad70c54c4bf01d590dec14f');args=p.parse_args()
if hashlib.sha256(args.runtime.read_bytes()).hexdigest()!=args.runtime_sha256:raise RuntimeError('Windows runtime checksum differs.')
out=root/'build';out.mkdir(exist_ok=True);app=out/'preview'
if app.exists():shutil.rmtree(app)
app.mkdir()
def run(cmd,cwd=project):
 env=os.environ.copy()
 env.setdefault('NSISDIR',str(args.toolchain/'usr/share/nsis'))
 subprocess.run([str(x)for x in cmd],cwd=cwd,check=True,env=env)
run(['node',project/'desktop/build-engine.mjs'])
run(['node',root/'prepare-integrated.mjs',app/'engine'])
run(['node',root/'updater/build.mjs',app/'updater.cjs'])
shutil.copy2(args.runtime,app/'EpikRuntime.exe');shutil.copy2(args.loader,app/'WebView2Loader.dll');shutil.copy2(args.bootstrapper,app/'MicrosoftEdgeWebview2Setup.exe')
bridge=(root/'src/bridge.js').read_text()+'\n'+(project/'client/display-shortcuts129.js').read_text();updates=(root/'src/updates-ui.js').read_text().replace("if(!api||document.documentElement.dataset.epikApp!=='desktop')return;","if(!api)return;")
(root/'src/bridge.h').write_text('#pragma once\nstatic const char* BRIDGE_JS=R"EPIK118('+bridge+'\n'+updates+')EPIK118";\n')
cc=args.toolchain/'usr/bin/x86_64-w64-mingw32-g++-posix';windres=args.toolchain/'usr/bin/x86_64-w64-mingw32-windres'
run([windres,'-O','coff','-i','app.rc','-o',out/'app.o'],root/'src')
common=[cc,'-std=c++17','-O2','-s','-static','-municode','-mwindows','-B'+str(args.toolchain/'usr/bin')+'/']
run(common+['main.cpp',out/'app.o','-o',app/'EpikBlox.exe','-lshell32','-lshlwapi','-lole32','-luuid','-luser32','-lgdi32'],root/'src')
run(common+[root/'src/launcher.cpp',out/'app.o','-o',out/'EpikBloxClient.exe','-lshell32','-luser32'])
run(common+[root/'src/updater.cpp',out/'app.o','-o',app/'EpikUpdater.exe','-lshell32','-lshlwapi','-lole32','-luuid','-luser32','-lgdi32','-lcomctl32'])
run(common+[root/'presence/windows.cpp','-o',app/'EpikPresence.exe','-luser32'])
for name in ['README.md','LICENSES.txt']:shutil.copy2(root/name,app/name)
node_license=args.runtime.parent/'NODE-LICENSE'
if node_license.exists():shutil.copy2(node_license,app/'NODE-LICENSE')
files={str(f.relative_to(app)).replace(os.sep,'/'):{'size':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}for f in app.rglob('*')if f.is_file() and not any(part.startswith('.') for part in f.relative_to(app).parts)}
(app/'integrity.json').write_text(json.dumps({'version':'0.3.6','gameplayRuntime':'WebGL/JavaScript/WebAssembly inside WebView2','sameWindowGameplay':True,'separateGameExecutable':False,'godotBundled':False,'windowsHandsOnValidated':False,'files':files},indent=2)+'\n')
assert 'EpikRenderer.exe' not in files and 'simulation.cjs' not in files
assert not any(name.lower().endswith(('.gd','.pck')) or 'godot' in name.lower()for name in files)
for name in ['release.nsi','migration.nsi']:run([args.toolchain/'usr/bin/makensis','-V2',name],root/'installer')
d=out/'migration';d.mkdir(exist_ok=True)
with zipfile.ZipFile(d/'engine.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6)as z:z.write(out/'EpikBloxMigration.exe','EpikbloxEngine.exe')
(d/'client.pck').write_text('EpikBlox 0.3.6 migration compatibility marker. This is not an engine or game pack.\n')
print(json.dumps({'files':len(files),'bytes':sum(x['size']for x in files.values()),'installer':str(out/'EpikBlox-0.3.6-Setup.exe')}))
