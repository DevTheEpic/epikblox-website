#!/usr/bin/env python3
"""Build a native checkpoint; Godot and Windows release template are explicit inputs."""
import argparse, hashlib, json, os, shutil, subprocess, tempfile, zipfile
from pathlib import Path
p = argparse.ArgumentParser()
p.add_argument('--godot',required=True); p.add_argument('--windows-template',required=True); p.add_argument('--makensis',required=True)
a = p.parse_args(); root=Path(__file__).resolve().parent; build=root/'build'; build.mkdir(exist_ok=True)
preset=root/'export_presets.cfg'; original=preset.read_text()
try:
 text=original.replace('custom_template/release=""','custom_template/release='+json.dumps(str(Path(a.windows_template).resolve())))
 preset.write_text(text)
 subprocess.run([a.godot,'--headless','--path',str(root),'--editor','--import','--quit'],check=True)
 subprocess.run([a.godot,'--headless','--path',str(root),'--export-pack','Windows Native',str(build/'client.pck')],check=True)
finally:preset.write_text(original)
shutil.copyfile(a.windows_template,build/'EpikbloxEngine.exe')
nsis_env=dict(os.environ)
nsis_dir=Path(a.makensis).resolve().parent.parent
if (nsis_dir/'Stubs').is_dir():nsis_env['NSISDIR']=str(nsis_dir)
for script in ['launcher.nsi','setup.nsi']:subprocess.run([a.makensis,'-V2',script],cwd=root/'installer',env=nsis_env,check=True)
engine_zip=build/'engine.zip'
reuse=False
if engine_zip.exists():
 try:
  with zipfile.ZipFile(engine_zip) as archive:reuse=hashlib.sha256(archive.read('EpikbloxEngine.exe')).digest()==hashlib.sha256((build/'EpikbloxEngine.exe').read_bytes()).digest()
 except (OSError,zipfile.BadZipFile,KeyError):pass
if not reuse:
 with zipfile.ZipFile(engine_zip,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as archive:archive.write(build/'EpikbloxEngine.exe','EpikbloxEngine.exe')
files={f.name:{'size':f.stat().st_size,'sha256':hashlib.file_digest(f.open('rb'),'sha256').hexdigest()} for f in build.iterdir() if f.is_file() and f.suffix in ['.exe','.pck','.zip']}
(build/'build-info.json').write_text(json.dumps({'version':'0.2.1','engine':'Godot 4.7.2','renderer':'native OpenGL Compatibility','files':files},indent=2)+'\n')
print(json.dumps(files,indent=2))
