from pathlib import Path
import subprocess, json, hashlib
from concurrent.futures import ThreadPoolExecutor

root=Path(__file__).resolve().parents[2]
site='https://epikblox-website.justusguy421.workers.dev'
paths=['/new/search/?q=te','/new/bobux/','/new/games/crossroads','/new/search125.js','/new/search125.css','/api/search?q=te','/api/search?q=bu','/api/search?q=ro','/api/search?q=%5B%2E*','/api/search?q=a','/api/search?q=te&playersPage=2&gamesPage=2','/api/me','/native-desktop/updates/latest.json']
def get(path):
    result=subprocess.run(['curl','-sSL','--max-time','45','-w','\n%{http_code}',site+path],capture_output=True,check=True)
    body,status=result.stdout.rsplit(b'\n',1)
    return path,(body,int(status))
responses=dict(ThreadPoolExecutor(max_workers=4).map(get,paths))
report={'site':site,'passed':True,'pages':{},'queries':{},'assets':{},'liveData':True}
for path in paths:
    body,status=responses[path]
    assert status==200,(path,status,body[:200])
    if path.startswith('/new/') and not path.endswith(('.js','.css')):
        html=body.decode()
        assert 'src="/new/search125.js"' in html,path
        assert 'src="/search115.js"' not in html,path
        assert 'href="/new/search125.css"' in html,path
        report['pages'][path]={'status':status,'newSearchScript':True,'newStyles':True}
    elif path.endswith(('.js','.css')):
        local=(root/'stage125/assets'/path.lstrip('/')).read_bytes()
        assert body==local,path
        report['assets'][path]={'status':status,'sha256':hashlib.sha256(body).hexdigest(),'matchesStaged':True}
    elif path.startswith('/api/search'):
        data=json.loads(body)
        players,games=data['players'],data['games']
        assert all(players[i]['friends']>=players[i+1]['friends'] for i in range(len(players)-1)),path
        assert all(games[i]['visits']>=games[i+1]['visits'] for i in range(len(games)-1)),path
        assert all(set(p)<=set(['playerId','username','friends','url','headshot']) for p in players),path
        report['queries'][path]={'status':status,'players':len(players),'games':len(games),'playersTotal':data['playersTotal'],'gamesTotal':data['gamesTotal'],'sorted':True,'publicFieldsOnly':True}
    elif path=='/api/me':
        report['anonymousSessionOK']=json.loads(body).get('loggedIn')==False
        assert report['anonymousSessionOK']
    elif path=='/native-desktop/updates/latest.json':
        data=json.loads(body)
        report['clientVersion']=data['version']
        assert data['version']=='0.3.4'
(root/'qa/search125/live-results.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
