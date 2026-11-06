import json,urllib.request,urllib.error
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
base='https://epikblox-website.justusguy421.workers.dev'
cases=[('/play/terrian-test/',200,'epikblox://play?game=terrian-test'),('/new/play/test/',200,'epikblox://play?game=test'),('/new/build',200,'epikblox://build'),('/game.js',410,'Gameplay is installed'),('/%67ame.js',410,'Gameplay is installed'),('/join-game.js',410,'Gameplay is installed'),('/physics.js',410,'Gameplay is installed'),('/terrain106.js',410,'Gameplay is installed'),('/build/client.js',410,'Gameplay is installed'),('/vendor/rapier/rapier.mjs',410,'Gameplay is installed'),('/api/gameplay-lab97',410,'Gameplay is installed'),('/new/games/terrian-test/',200,'Opens in EpikBlox Client.'),('/app-launch111.js',200,'epikblox://play'),('/game-page-2017.js',200,'showServerJoin'),('/server-join.js',200,'launchLink111'),('/api/me',200,'loggedIn'),('/download/latest.yml',200,'1.290.11417')]
def check(c):
 p,status,needle=c;req=urllib.request.Request(base+p,headers={'User-Agent':'EpikBloxReleaseVerification/112'})
 try:r=urllib.request.urlopen(req,timeout=30)
 except urllib.error.HTTPError as e:r=e
 body=r.read().decode(errors='replace');assert r.status==status,(p,r.status,body[:80]);assert needle in body,(p,needle);return {'path':p,'status':r.status,'passed':True}
with ThreadPoolExecutor(max_workers=5) as pool:results=list(pool.map(check,cases))
req=urllib.request.Request(base+'/api/multiplayer-ticket?game=test',method='POST',data=b'',headers={'User-Agent':'EpikBloxReleaseVerification/112','Origin':base})
try:r=urllib.request.urlopen(req,timeout=30)
except urllib.error.HTTPError as e:r=e
assert r.status==403 and json.loads(r.read())['code']=='APP_REQUIRED';results.append({'path':'browser multiplayer ticket','status':403,'passed':True})
Path('stage112/live-checks.json').write_text(json.dumps(results,indent=2));print(json.dumps({'checksPassed':len(results)}))
