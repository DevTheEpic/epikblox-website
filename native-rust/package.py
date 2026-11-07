from pathlib import Path
import shutil, subprocess, hashlib, json, zipfile, os
root=Path(__file__).resolve().parent
out=root/'release';out.mkdir(exist_ok=True)
app=out/'portable'
if app.exists():shutil.rmtree(app)
app.mkdir()
shutil.copy2(root/'target/release/EpikBlox.exe',app/'EpikBlox.exe')
for name in ['WebView2Loader.dll','MicrosoftEdgeWebview2Setup.exe']:shutil.copy2(root/'site-tools'/name,app/name)
redist=Path(os.environ['VCToolsRedistDir'])/'x64'
crt=list(redist.glob('Microsoft.VC*.CRT'))
if not crt:raise RuntimeError('MSVC runtime redistributable folder is missing')
for dll in crt[0].glob('*.dll'):shutil.copy2(dll,app/dll.name)

shutil.copytree(root/'assets',app/'assets',dirs_exist_ok=True)
shutil.copy2(root/'THIRD-PARTY.txt',app/'THIRD-PARTY.txt')
shutil.copytree(root/'licenses',app/'licenses',dirs_exist_ok=True)
shutil.copy2(root.parent/'native-desktop/vendor/WebView2-LICENSE.txt',app/'licenses/WebView2.txt')
subprocess.run(['rc','/nologo','/I'+str(root),'/fo'+str(out/'launcher.res'),str(root/'c/app.rc')],check=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE',str(root/'c/launcher.c'),'/Fo'+str(out/'launcher.obj'),str(out/'launcher.res'),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','shell32.lib','ole32.lib','user32.lib','/OUT:'+str(out/'EpikBloxClient.exe')],check=True)
for file in app.rglob('*'):
 if file.suffix.lower() in {'.js','.html','.wasm'}:raise RuntimeError('Unexpected bundled website/game script: '+str(file))
with zipfile.ZipFile(out/'EpikBlox-0.4.2-Portable.zip','w',zipfile.ZIP_DEFLATED)as archive:
 for file in app.rglob('*'):
  if file.is_file():archive.write(file,Path('EpikBlox')/file.relative_to(app))
(out/'SHA256SUMS.txt').write_text(''.join(hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.name+'\n'for f in sorted(out.glob('*.zip'))))
