from pathlib import PurePosixPath,Path
import hashlib,json,zipfile,struct
file=Path(__file__).resolve().parent/'release/Epikblox.zip'
with zipfile.ZipFile(file) as archive:
 names=set(archive.namelist())
 for name in names:
  p=PurePosixPath(name);assert not p.is_absolute() and '..' not in p.parts,'Unsafe ZIP path'
  assert not any(n.lower().startswith('node_modules') for n in p.parts),'Unexpected Node runtime'
 assert not any('webview2' in n.lower() for n in names),'WebView2 is still bundled'
 assert {name.split('/')[0] for name in names}=={'EpikBlox.exe','Uninstall.exe','UserData'},'Unexpected files at the ZIP top level'
 assert 'UserData/Profile/' in names,'Profile folder is missing'
 prefix='UserData/Runtime/'
 assert prefix+'opengl32.dll' not in names,'Test graphics drivers were bundled'
 for name in ['EpikBlox.exe','Uninstall.exe',prefix+'EpikBlox.exe',prefix+'libcef.dll',prefix+'assets/launcher/EpikBloxClient.exe']:
  assert archive.read(name)[:2]==b'MZ',name+' is missing'
 for name in ['EpikBlox.exe','UserData/EpikBloxStudio.exe',prefix+'EpikBlox.exe']:
  exe=archive.read(name);offset=struct.unpack_from('<I',exe,0x3c)[0];assert struct.unpack_from('<H',exe,offset+4)[0]==0x8664,'App is not x64: '+name
 game=json.loads(archive.read(prefix+'assets/manifest.json'))
 for item in game['files']:
  data=archive.read(prefix+'assets/'+item['path']);assert len(data)==item['size'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Native game asset mismatch: '+item['path']
 ui=json.loads(archive.read(prefix+'ui/manifest.json'))
 assert ui['version']=='0.4.8'
 for name,item in ui['files'].items():
  data=archive.read(prefix+'ui'+name);assert len(data)==item['size'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Bundled UI mismatch: '+name
 assert 'Recent Games' in archive.read(prefix+'ui/new/index.html').decode()
 download=archive.read(prefix+'ui/new/download/index.html').decode()
 assert 'data-epik-bundle' in download and 'download="Epikblox.zip"' in download and 'Portable ZIP' not in download,'The bundled download page is outdated'
 assert b'WebView2' not in archive.read(prefix+'THIRD-PARTY.txt')
 assert 'version=0.4.8' in archive.read(prefix+'EpikBlox.ini').decode()
 print(f'ZIP verified: three top-level entries, x64 native gameplay, {len(ui["files"])} local website resources and the required runtime inside UserData.')
