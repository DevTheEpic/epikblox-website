from pathlib import Path
import shutil, subprocess, hashlib, json, zipfile, os
root=Path(__file__).resolve().parent
out=root/'release';out.mkdir(exist_ok=True)
bundle=out/'bundle'
if bundle.exists():shutil.rmtree(bundle)
bundle.mkdir()
app=bundle/'UserData/Runtime'
app.mkdir(parents=True)
(bundle/'UserData/Profile').mkdir()
shutil.copy2(root/'target/release/EpikBlox.exe',app/'EpikBlox.exe')
sdk=Path((root/'site-tools/cef-root.txt').read_text().strip())
for file in (sdk/'Release').iterdir():
 if file.is_file() and file.suffix.lower() in {'.dll','.bin','.dat','.json'}:shutil.copy2(file,app/file.name)
for file in (sdk/'Resources').iterdir():
 if file.is_file():shutil.copy2(file,app/file.name)
(app/'locales').mkdir()
shutil.copy2(sdk/'Resources/locales/en-US.pak',app/'locales/en-US.pak')
redist=Path(os.environ['VCToolsRedistDir'])/'x64'
crt=list(redist.glob('Microsoft.VC*.CRT'))
if not crt:raise RuntimeError('MSVC runtime redistributable folder is missing')
for dll in crt[0].glob('*.dll'):shutil.copy2(dll,app/dll.name)
shutil.copytree(root/'assets',app/'assets')
shutil.copytree(root/'ui',app/'ui')
shutil.copy2(root/'THIRD-PARTY.txt',app/'THIRD-PARTY.txt')
shutil.copytree(root/'licenses',app/'licenses')
for dependency in ['three','html2canvas','jpeg-js','@jsquash/webp','@dimforge/rapier3d-compat']:
 for notice in (root.parent/'node_modules'/dependency).glob('LICENSE*'):
  if notice.is_file():shutil.copy2(notice,app/'licenses'/(dependency.replace('/','-')+'-'+notice.name+'.txt'))
shutil.copy2(root.parent/'epikblox-blank/public/new/fonts/OFL.txt',app/'licenses/Source-Sans-Pro-OFL.txt')
for name in ['LICENSE.txt','CREDITS.html']:
 if not (sdk/name).is_file():raise RuntimeError('CEF license notice is missing: '+name)
 shutil.copy2(sdk/name,app/'licenses'/('CEF-'+name))
(app/'EpikBlox.ini').write_text('[EpikBlox]\nbundle=1\nversion=0.4.8\n')
subprocess.run(['rc','/nologo','/I'+str(root),'/fo'+str(out/'launcher.res'),str(root/'c/app.rc')],check=True)
(app/'assets/launcher').mkdir(parents=True,exist_ok=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE',str(root/'c/launcher.c'),'/Fo'+str(out/'launcher.obj'),str(out/'launcher.res'),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','shell32.lib','ole32.lib','user32.lib','advapi32.lib','/OUT:'+str(app/'assets/launcher/EpikBloxClient.exe')],check=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE',str(root/'c/bundle-launcher.c'),'/Fo'+str(out/'bundle-launcher.obj'),str(out/'launcher.res'),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','shell32.lib','ole32.lib','user32.lib','/OUT:'+str(bundle/'EpikBlox.exe')],check=True)
# Both launchers select a mode of exactly the same engine and encrypted profile.
subprocess.run(['rc','/nologo','/dEPIK_STUDIO','/I'+str(root),'/fo'+str(out/'studio.res'),str(root/'c/app.rc')],check=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE','/DEPIK_STUDIO',str(root/'c/bundle-launcher.c'),'/Fo'+str(out/'studio-launcher.obj'),str(out/'studio.res'),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','shell32.lib','ole32.lib','user32.lib','/OUT:'+str(bundle/'UserData/EpikBloxStudio.exe')],check=True)
files=sorted(f for f in bundle.rglob('*') if f.is_file())
lines=[]
for file in files:
 rel=str(file.relative_to(bundle));assert not any(c in rel for c in ['$', '"', '\n'])
 lines.append(' Delete "$INSTDIR\\'+rel+'"')
for folder in sorted([p for p in bundle.rglob('*') if p.is_dir()],key=lambda p:len(p.parts),reverse=True):lines.append(' RMDir "$INSTDIR\\'+str(folder.relative_to(bundle))+'"')
(out/'uninstall-files.nsh').write_text('\n'.join(lines)+'\n')
nsis=shutil.which('makensis') or str(Path(os.environ.get('ProgramFiles(x86)','C:/Program Files (x86)'))/'NSIS/makensis.exe')
subprocess.run([nsis,str(root/'bundle-uninstaller.nsi')],check=True)
subprocess.run([str(out/'MakeUninstaller.exe'),'/S'],check=True)
if (bundle/'Uninstall.exe').read_bytes()[:2]!=b'MZ':raise RuntimeError('Uninstaller could not be generated')
with zipfile.ZipFile(out/'Epikblox.zip','w',zipfile.ZIP_DEFLATED,compresslevel=9)as archive:
 archive.write(bundle/'UserData/Profile','UserData/Profile/')
 for file in bundle.rglob('*'):
  if file.is_file():archive.write(file,file.relative_to(bundle))
(out/'SHA256SUMS.txt').write_text(hashlib.sha256((out/'Epikblox.zip').read_bytes()).hexdigest()+'  Epikblox.zip\n')
print('Created Epikblox.zip with only EpikBlox.exe, Uninstall.exe and UserData at its top level.')
