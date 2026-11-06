import urllib.request, json, re, hashlib
from pathlib import Path
base='https://epikblox-website.justusguy421.workers.dev'
headers={'User-Agent':'EpikBloxReleaseVerification/113 EpikbloxApp/Desktop/1.290.11418'}
def read(path):
 with urllib.request.urlopen(urllib.request.Request(base+path,headers=headers),timeout=45) as r:return r.status,r.url,r.read()
status,_,body=read('/api/community-games');games=json.loads(body)['games'];assert games
checks=[]
for g in games:
 status,url,body=read(g['url']);assert status==200 and g['playURL'].encode() in body
 status,_,body=read('/api/community-games/'+str(g['id']));data=json.loads(body);assert data['gameId']==g['gameId'] and data['playURL']==g['playURL']
 checks.append({'id':g['id'],'detailsStatus':status,'canonicalURL':url,'playURL':g['playURL']})
 print('PASS community game',g['id'],flush=True)
Path('stage113/community-live.json').write_text(json.dumps({'games':checks,'fullWindowsGameplayTest':False},indent=2))
print('PASS all',len(checks),'published community detail/metadata routes')
