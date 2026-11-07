"""Prepare the bundled CEF renderer; no Edge/WebView2 install is needed."""
import hashlib,json,urllib.request,tarfile,subprocess,shutil,os
from pathlib import Path
VERSION='156.0.26+g8ea0c73+chromium-156.0.8078.88'
NAME=f'cef_binary_{VERSION}_windows64_minimal'
SHA256='2b0aa070793a6bb858b737f5edf9cb01a3ef7b9adcad5efe1e08affaf250f809'
root=Path(__file__).resolve().parent;out=root/'site-tools';out.mkdir(exist_ok=True)
archive=out/(NAME+'.tar.bz2');sdk=out/NAME
if not archive.exists() or hashlib.sha256(archive.read_bytes()).hexdigest()!=SHA256:
 temporary=archive.with_suffix('.partial')
 with urllib.request.urlopen('https://cef-builds.spotifycdn.com/'+archive.name,timeout=120) as source,temporary.open('wb') as target:
  while block:=source.read(1024*1024):target.write(block)
 if hashlib.sha256(temporary.read_bytes()).hexdigest()!=SHA256:raise RuntimeError('CEF release checksum mismatch')
 temporary.replace(archive)
if not (sdk/'Release/libcef.dll').exists():
 with tarfile.open(archive) as package:package.extractall(out,filter='data')
(out/'cef-root.txt').write_text(str(sdk))
if os.name=='nt':
 build=out/'build'
 subprocess.run(['cmake','-S',str(sdk),'-B',str(build),'-G','Ninja','-DCMAKE_BUILD_TYPE=Release','-DUSE_SANDBOX=OFF','-DCEF_RUNTIME_LIBRARY_FLAG=/MD'],check=True)
 subprocess.run(['cmake','--build',str(build),'--target','libcef_dll_wrapper','--parallel','4'],check=True)
 target=root/'target/release';target.mkdir(parents=True,exist_ok=True)
 for file in (sdk/'Release').glob('*.dll'):shutil.copy2(file,target/file.name)
print('Verified bundled CEF runtime and prepared the native page bridge.')
