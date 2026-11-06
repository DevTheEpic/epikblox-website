import urllib.request,json,hashlib,re,concurrent.futures,zipfile,io
from pathlib import Path
root=Path('/workspace/scratch/7f0fc0ed844b/source120/unpacked/EpikBlox-Social-Chat-61');site='https://epikblox-website.justusguy421.workers.dev'
def get(p):
 try:
  with urllib.request.urlopen(urllib.request.Request(site+p,headers={'Cache-Control':'no-cache','User-Agent':'EpikBlox-Release-Verification/120'}),timeout=60)as r:return r.status,dict(r.headers),r.read()
 except urllib.error.HTTPError as e:
  print('HTTP failure',p,e.code,e.read(300).decode(errors='replace'),flush=True);raise
paths=['/download/windows.json','/native-desktop/latest.json','/native-preview/latest.json','/native/latest.json','/download/latest.yml','/new/download/','/api/me','/new/games/']
with concurrent.futures.ThreadPoolExecutor(max_workers=4)as pool:items=dict(zip(paths,pool.map(get,paths)))
win=json.loads(items['/download/windows.json'][2]);native=json.loads(items['/native-desktop/latest.json'][2]);legacy=json.loads(items['/native-preview/latest.json'][2]);local=json.load(open(root/'stage120/installer.json'));assert win==local;assert native['version']=='0.3.3';assert legacy['version']=='0.3.3';assert legacy==json.loads(items['/native/latest.json'][2]);assert b'1.290.11426' in items['/download/latest.yml'][2]
url='/download/Epikblox-'+win['sha256']+'.exe';assert url in items['/new/download/'][2].decode();status,headers,installer=get(url);assert len(installer)==win['size'] and hashlib.sha256(installer).hexdigest()==win['sha256'];assert installer==(root/'native-desktop/build/EpikBlox-0.3.3-Setup.exe').read_bytes()
def verify_parts(component):
 with concurrent.futures.ThreadPoolExecutor(max_workers=3)as pool:data=list(pool.map(lambda p:get(p['path'])[2],component['parts']))
 for part,b in zip(component['parts'],data):assert len(b)==part['size'] and hashlib.sha256(b).hexdigest()==part['sha256']
 result=b''.join(data);assert len(result)==component['size'] and hashlib.sha256(result).hexdigest()==component['sha256'];return result
assert verify_parts(native)==(root/'native-desktop/build/EpikBlox-0.3.3-Update.exe').read_bytes()
for component in legacy['components']:
 data=verify_parts(component)
 if component['name']=='engine.zip':
  with zipfile.ZipFile(io.BytesIO(data))as z:
   assert z.namelist()==['EpikbloxEngine.exe'];assert z.read('EpikbloxEngine.exe')==(root/'native-desktop/build/EpikBloxMigration.exe').read_bytes();assert hashlib.sha256(z.read('EpikbloxEngine.exe')).hexdigest()==component['unpacked_sha256']
 else:assert data==(root/'native-desktop/build/migration/client.pck').read_bytes()
try:
 get('/game.js');raise AssertionError('Browser gameplay asset is enabled')
except urllib.error.HTTPError as e:assert e.code==410
report={'publicInstallerMatchesBuild':True,'publicDownloadButton':url,'bytes':len(installer),'sha256':win['sha256'],'nativeFeed':'0.3.3','legacyMigrationFeed':'0.3.3','electronMigrationFeed':'1.290.11426','allUpdatePartsVerified':True,'nativeTransitionBytes':native['size'],'accountEndpointStatus':items['/api/me'][0],'gamesPageStatus':items['/new/games/'][0],'siteGameplayEnabled':False,'windowsExecutionVerified':False,'twoRealClientsVerified':False}
(root/'qa/client120/public-download-verification.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report),flush=True)
