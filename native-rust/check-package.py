from pathlib import PurePosixPath,Path
import hashlib,json,zipfile,struct
file=Path(__file__).resolve().parent/'release/Epikblox.zip'
with zipfile.ZipFile(file) as archive:
 names=set(archive.namelist())
 for name in names:
  p=PurePosixPath(name);assert not p.is_absolute() and '..' not in p.parts,'Unsafe ZIP path'
  assert not any(n.lower().startswith('node_modules') for n in p.parts),'Unexpected Node runtime'
 assert not any('webview2' in n.lower() for n in names),'WebView2 is still bundled'
 for name in ['EpikBlox.exe','Uninstall.exe','libcef.dll','assets/launcher/EpikBloxClient.exe']:
  assert archive.read(name)[:2]==b'MZ',name+' is missing'
 exe=archive.read('EpikBlox.exe');offset=struct.unpack_from('<I',exe,0x3c)[0];assert struct.unpack_from('<H',exe,offset+4)[0]==0x8664,'App is not x64'
 game=json.loads(archive.read('assets/manifest.json'))
 for item in game['files']:
  data=archive.read('assets/'+item['path']);assert len(data)==item['size'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Native game asset mismatch: '+item['path']
 ui=json.loads(archive.read('ui/manifest.json'))
 assert ui['version']=='0.4.4'
 for name,item in ui['files'].items():
  data=archive.read('ui'+name);assert len(data)==item['size'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Bundled UI mismatch: '+name
 assert 'Recent Games' in archive.read('ui/new/index.html').decode()
 download=archive.read('ui/new/download/index.html').decode()
 assert 'data-epik-bundle' in download and 'download="Epikblox.zip"' in download and 'Portable ZIP' not in download,'The bundled download page is outdated'
 assert b'WebView2' not in archive.read('THIRD-PARTY.txt')
 print(f'ZIP verified: x64 native gameplay, {len(ui["files"])} local website resources, bundled Chromium DLLs and Uninstall.exe.')
