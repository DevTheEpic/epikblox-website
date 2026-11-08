"""Assemble and verify a private Windows candidate from the tested D3D12 package."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

native=Path(__file__).resolve().parent
base,staging,output=map(lambda value:Path(value).resolve(),sys.argv[1:])
def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

assert digest(base)=='5d20f8810ab16db97b81ad818f3a1776e9d5383e18ad4f2fd1220053da421c3f'
app=staging/'native-rust/release/bundle'
app.mkdir(parents=True)
with zipfile.ZipFile(base) as archive:
    archive.extractall(app)
runtime=app/'UserData/Runtime'
shutil.copyfile(native/'CheckLighting.cmd',app/'UserData/CheckLighting.cmd')
icon=staging/'native-desktop/assets/source/icon.ico'
icon.parent.mkdir(parents=True)
shutil.copyfile(runtime/'assets/icon.ico',icon)
shutil.copyfile(native/'target/release/EpikBlox.exe',runtime/'EpikBlox.exe')
shutil.copytree(native/'studio-icons',runtime/'assets/studio',dirs_exist_ok=True,ignore=shutil.ignore_patterns('*.ico'))
studio=app/'UserData/EpikBloxStudio.exe'
res=staging/'studio.res'
subprocess.run(['rc','/nologo','/dEPIK_STUDIO','/I'+str(native),'/fo'+str(res),str(native/'c/app.rc')],cwd=native,check=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE','/DEPIK_D3D12','/DEPIK_STUDIO',str(native/'c/bundle-launcher.c'),str(res),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','shell32.lib','ole32.lib','user32.lib','/OUT:'+str(studio)],cwd=staging,check=True)
player_res=staging/'player.res'
subprocess.run(['rc','/nologo','/I'+str(native),'/fo'+str(player_res),str(native/'c/app.rc')],cwd=native,check=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE','/DEPIK_D3D12',str(native/'c/bundle-launcher.c'),str(player_res),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','shell32.lib','ole32.lib','user32.lib','/OUT:'+str(app/'EpikBlox.exe')],cwd=staging,check=True)
stable=runtime/'assets/launcher/EpikBloxClient.exe'
resource=staging/'stable.res'
subprocess.run(['rc','/nologo','/I'+str(native),'/fo'+str(resource),str(native/'c/app.rc')],cwd=native,check=True)
subprocess.run(['cl','/nologo','/O2','/MT','/std:c11','/DUNICODE','/D_UNICODE',str(native/'c/launcher.c'),str(resource),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:wWinMainCRTStartup','advapi32.lib','shell32.lib','user32.lib','/OUT:'+str(stable)],cwd=staging,check=True)
ui_dir=runtime/'ui'
ui_manifest=ui_dir/'manifest.json'
ui_document=json.loads(ui_manifest.read_bytes())
for url, source in [('/new/download/index.html','index.html'),('/download/bundle-download.js','bundle-download.js')]:
    item=ui_document['files'][url]
    content=(native.parent/'epikblox-blank/public/download'/source).read_bytes()
    (ui_dir/url.lstrip('/')).write_bytes(content)
    item.update(size=len(content),sha256=hashlib.sha256(content).hexdigest())
ui_manifest.write_text(json.dumps(ui_document,separators=(',',':')),encoding='utf-8')
subprocess.run([sys.executable,str(native/'pack-interface.py'),str(ui_dir)],check=True)
script=staging/'native-rust/bundle-uninstaller.nsi'
shutil.copyfile(native/script.name,script)
lines=[]
for f in sorted(app.rglob('*'),key=lambda p:(p.is_dir(),-len(p.parts),str(p))):
    rel=str(f.relative_to(app))
    if rel=='Uninstall.exe':continue
    assert not any(c in rel for c in '$"\n\r')
    lines.append(f' {"RMDir" if f.is_dir() else "Delete"} "$INSTDIR\\{rel}"')
(script.parent/'release/uninstall-files.nsh').write_text('\n'.join(lines)+'\n',encoding='utf-8')
nsis=shutil.which('makensis') or str(Path(os.environ['ProgramFiles(x86)'])/'NSIS/makensis.exe')
subprocess.run([nsis,'/V2','/DEPIK_D3D12_TRIAL',str(script)],cwd=script.parent,check=True)
(app/'Uninstall.exe').unlink()
subprocess.run([str(script.parent/'release/MakeUninstaller.exe'),'/S'],check=True)
output.mkdir(parents=True,exist_ok=True)
package=output/'EpikBlox-Player-Studio-Preview.zip'
with zipfile.ZipFile(package,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for f in sorted(app.rglob('*')):
        if f.is_file() or f==app/'UserData/Profile':
            z.write(f,f.relative_to(app))
assert b'rendererTrial=Direct3D12' in (runtime/'EpikBlox.ini').read_bytes()
summary={'packageSha256':digest(package),'source':os.environ['GITHUB_SHA'],'bytes':package.stat().st_size,'engine':digest(runtime/'EpikBlox.exe'),'studio':digest(studio)}
(output/'manifest.json').write_text(json.dumps(summary,indent=2))
print(summary)
