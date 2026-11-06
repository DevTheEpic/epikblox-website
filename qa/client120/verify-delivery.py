from pathlib import Path
import urllib.request,urllib.error,hashlib,json,concurrent.futures
root=Path(__file__).resolve().parents[2];site='https://epikblox-website.justusguy421.workers.dev'
def get(p):
 try:
  with urllib.request.urlopen(urllib.request.Request(site+p,headers={'User-Agent':'EpikbloxNativeUpdater/0.3.3','Cache-Control':'no-cache','Accept-Encoding':'identity'}),timeout=60)as r:return r.status,dict(r.headers),r.read()
 except urllib.error.HTTPError as e:return e.code,dict(e.headers),e.read()
paths=['/native-desktop/updates/latest.json','/native-desktop/latest.json','/download/windows.json','/download/latest.yml','/native-preview/latest.json','/native/latest.json']
with concurrent.futures.ThreadPoolExecutor(max_workers=3)as pool:responses=dict(zip(paths,pool.map(get,paths)))
assert all(v[0]==200 for v in responses.values()),[(p,v[0])for p,v in responses.items()]
for p,v in responses.items():assert next(x for k,x in v[1].items()if k.lower()=='cache-control')=='no-store',p
feed=json.loads(responses[paths[0]][2]);assert feed==json.loads((root/'stage120/update-feed.json').read_text())
status,headers,manifest=get(feed['manifest']['path']);assert status==200 and hashlib.sha256(manifest).hexdigest()==feed['manifest']['sha256'] and len(manifest)==feed['manifest']['size']
transition=json.loads(responses[paths[1]][2]);assert transition==json.loads((root/'stage120/transition.json').read_text())
bootstrap=b''
for p in transition['parts']:
 status,_,data=get(p['path']);assert status==200 and len(data)==p['size'] and hashlib.sha256(data).hexdigest()==p['sha256'];bootstrap+=data
assert bootstrap==(root/'native-desktop/build/EpikBlox-0.3.3-Update.exe').read_bytes()
release=json.loads(responses[paths[2]][2]);assert release==json.loads((root/'stage120/installer.json').read_text())
with concurrent.futures.ThreadPoolExecutor(max_workers=3)as pool:parts=list(pool.map(lambda p:get(p['path']),release['parts']))
for p,r in zip(release['parts'],parts):assert r[0]==200 and len(r[2])==p['size']
installer=b''.join(r[2]for r in parts);assert hashlib.sha256(installer).hexdigest()==release['sha256'];assert installer==(root/'native-desktop/build/EpikBlox-0.3.3-Setup.exe').read_bytes()
assert b'1.290.11426' in responses['/download/latest.yml'][2]
legacy=json.loads(responses['/native-preview/latest.json'][2]);assert legacy==json.loads(responses['/native/latest.json'][2]) and legacy['version']=='0.3.3'
website={}
for p in ['/new/download/','/api/me','/new/games/','/game.js']:
 status,_,body=get(p);website[p]={'status':status}
 if status==429:website[p]['limitation']='Cloudflare rate limit, also observed before deployment'
 if p=='/new/download/' and status==200:assert ('/download/Epikblox-'+release['sha256']+'.exe').encode()in body
report={'release':'0.3.3','updateFeedLive':True,'transitionBootstrapVerified':True,'bootstrapBytes':len(bootstrap),'updateManifestVerified':True,'firstInstallPartsVerified':True,'installerBytes':len(installer),'installerSha256':release['sha256'],'legacyMigrationFeedsCorrect':True,'feedCaching':'no-store','website':website,'windowsExecutionTested':False}
(root/'qa/client120/live-delivery-results.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report),flush=True)
