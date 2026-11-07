from pathlib import PurePosixPath,Path
import hashlib,json,zipfile,struct
file=Path(__file__).resolve().parent/'release/Epikblox.zip'
with zipfile.ZipFile(file) as archive:
 names=set(archive.namelist())
 for name in names:
  p=PurePosixPath(name);assert not p.is_absolute() and '..' not in p.parts,'Unsafe ZIP path'
  assert not any(n.lower().startswith('node_modules') for n in p.parts),'Unexpected Node runtime'
 assert not any('webview2' in n.lower() for n in names),'WebView2 is still bundled'
 for name in ['EpikBlox.exe','Uninstall.exe','libcef.dll']:
  assert archive.read('Epikblox/'+name)[:2]==b'MZ',name+' is missing'
 exe=archive.read('Epikblox/EpikBlox.exe');offset=struct.unpack_from('<I',exe,0x3c)[0];assert struct.unpack_from('<H',exe,offset+4)[0]==0x8664,'App is not x64'
 game=json.loads(archive.read('Epikblox/assets/manifest.json'))
 for item in game['files']:
  data=archive.read('Epikblox/assets/'+item['path']);assert len(data)==item['size'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Native game asset mismatch: '+item['path']
 ui=json.loads(archive.read('Epikblox/ui/manifest.json'))
 assert ui['version']=='0.4.4'
 for name,item in ui['files'].items():
  data=archive.read('Epikblox/ui'+name);assert len(data)==item['size'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Bundled UI mismatch: '+name
 assert 'Recent Games' in archive.read('Epikblox/ui/new/index.html').decode()
 assert b'WebView2' not in archive.read('Epikblox/THIRD-PARTY.txt')
 print(f'ZIP verified: x64 native gameplay, {len(ui["files"])} local website resources, bundled Chromium DLLs and Uninstall.exe.')
