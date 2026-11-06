"""Build the isolated native gameplay checkpoint. Stable updater feeds are not modified."""
import argparse,hashlib,json,os,shutil,subprocess,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent;project=root.parent
p=argparse.ArgumentParser();p.add_argument('--toolchain',type=Path,required=True);p.add_argument('--sdl',type=Path,required=True);p.add_argument('--loader',type=Path,required=True);p.add_argument('--simulation-runtime',type=Path,required=True);p.add_argument('--bootstrapper',type=Path);args=p.parse_args()
expected='dccc52de28d8df2ee22d2062424f8c563070d95d8ad70c54c4bf01d590dec14f'
assert hashlib.sha256(args.simulation_runtime.read_bytes()).hexdigest()==expected,'Use the verified official Node 22.23.4 win-x64 runtime'
out=root/'build';out.mkdir(exist_ok=True);app=out/'preview'
if app.exists():shutil.rmtree(app)
app.mkdir()
cc=args.toolchain/'usr/bin/x86_64-w64-mingw32-g++-posix';windres=args.toolchain/'usr/bin/x86_64-w64-mingw32-windres'
def run(cmd,cwd=project):subprocess.run([str(x) for x in cmd],cwd=cwd,check=True)
run(['node',root/'prepare-renderer.mjs',app/'renderer-assets'])
for file in ['prepare-avatar.py','prepare-hud.py','prepare-tools.py']:run(['python',root/file,app/'renderer-assets'])
run(['node',root/'simulation/build.mjs',app/'simulation.cjs'])
run(['node',root/'updater/build.mjs',app/'updater.cjs'])
shutil.copy2(args.simulation_runtime,app/'EpikSimulation.exe')
bridge=(root/'src/bridge.js').read_text();updates=(root/'src/updates-ui.js').read_text().replace("if(!api||document.documentElement.dataset.epikApp!=='desktop')return;","if(!api)return;")
(root/'src/bridge.h').write_text('#pragma once\nstatic const char* BRIDGE_JS=R"EPIK117('+bridge+'\n'+updates+')EPIK117";\n')
run([windres,'-O','coff','-i','app.rc','-o',out/'app.o'],root/'src')
common=[cc,'-std=c++17','-O2','-s','-static','-municode','-mwindows','-B'+str(args.toolchain/'usr/bin')+'/']
run(common+['main.cpp',out/'app.o','-o',app/'EpikBlox.exe','-lshell32','-lshlwapi','-lole32','-luuid','-luser32','-lgdi32'],root/'src')
run(common+[root/'renderer/main.cpp',out/'app.o','-o',app/'EpikRenderer.exe','-I'+str(root/'vendor/SDL2'),args.sdl/'x86_64-w64-mingw32/lib/libSDL2.dll.a','-lopengl32','-lshell32'])
run(common+[root/'src/launcher.cpp',out/'app.o','-o',out/'EpikBloxClient.exe','-lshell32','-luser32'])
run(common+[root/'src/updater.cpp',out/'app.o','-o',app/'EpikUpdater.exe','-lshell32','-lshlwapi','-lole32','-luuid','-luser32','-lgdi32','-lcomctl32'])
run(common+[root/'presence/windows.cpp','-o',app/'EpikPresence.exe','-luser32'])
shutil.copy2(args.sdl/'x86_64-w64-mingw32/bin/SDL2.dll',app/'SDL2.dll');shutil.copy2(args.loader,app/'WebView2Loader.dll')
if args.bootstrapper:shutil.copy2(args.bootstrapper,app/'MicrosoftEdgeWebview2Setup.exe')
shutil.copy2(root/'README.md',app/'README.md');shutil.copy2(root/'LICENSES.txt',app/'LICENSES.txt')
files={str(f.relative_to(app)).replace(os.sep,'/'):{'size':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()} for f in app.rglob('*') if f.is_file() and f.name!='integrity.json'}
(app/'integrity.json').write_text(json.dumps({'version':'0.3.0','nativeGameplayComplete':False,'authenticatedJoinImplemented':True,'liveMultiplayerValidated':False,'webGameplayBundled':False,'simulationRuntime':'Node.js 22.23.4 / Rapier 0.19.0; no browser','files':files},indent=2)+'\n')
assert not any(any(bad in name.lower() for bad in ['godot','electron','.pck','.gd','game.js','three.module']) for name in files)
run([args.toolchain/'usr/bin/makensis','-V2','setup.nsi'],root/'installer')
run([args.toolchain/'usr/bin/makensis','-V2','release.nsi'],root/'installer')
run([args.toolchain/'usr/bin/makensis','-V2','migration.nsi'],root/'installer')
bridge_dir=out/'migration';bridge_dir.mkdir(exist_ok=True)
with zipfile.ZipFile(bridge_dir/'engine.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:archive.write(out/'EpikBloxMigration.exe','EpikbloxEngine.exe')
(bridge_dir/'client.pck').write_text('EpikBlox 0.3.0 migration compatibility marker. This is not an engine or game pack.\n')
print(json.dumps({'files':len(files),'bytes':sum(x['size'] for x in files.values()),'installer':str(out/'EpikBlox-Native-Gameplay-Dev-Setup.exe')}))
