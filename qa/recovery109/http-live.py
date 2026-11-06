from pathlib import Path
import urllib.request,urllib.error,hashlib,json,concurrent.futures
root=Path(__file__).resolve().parents[2]
origin='https://epikblox-website.justusguy421.workers.dev'
ua='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
closed='Sorry! and error has occured. Please contact a staff member.'
assets=json.loads((root/'release109-changed-assets.json').read_text())
def request(path,body=None,origin_header=origin):
 headers={'User-Agent':ua,'Cache-Control':'no-cache'}
 if body is not None:headers.update({'Content-Type':'application/json','Origin':origin_header})
 req=urllib.request.Request(origin+path,data=json.dumps(body).encode() if body is not None else None,headers=headers)
 try:response=urllib.request.urlopen(req,timeout=45)
 except urllib.error.HTTPError as error:response=error
 return response,response.read()
def check(path):
 response,data=request(path)
 out={'path':path,'status':response.status,'cache':response.headers.get('Cache-Control'),'bytes':len(data)}
 if path in assets:
  assert response.status==200 and data==(root/'dist'/path[1:]).read_bytes(),path
  out['exactAsset']=True
 elif path in ['/forgot','/new/forgot/','/forgot/index.html']:
  assert response.status==200 and data.count(b'id="discord-recovery109"')==1,path
  assert b'id="reset-request"' in data and b'id="reset-complete"' in data
  assert b'/discord-recovery109.js?v=109' in data and b'/password-reset.js?v=109' in data
  assert b'Your current password cannot be retrieved.' in data
  assert response.headers.get('Referrer-Policy')=='no-referrer'
  assert 'no-store' in response.headers.get('Cache-Control','')
  out.update({'recoverySection':True,'emailPreserved':True,'noReferrer':True})
 elif path=='/api/password-reset/discord/status':
  assert response.status==200
  out['botAvailable']=json.loads(data)['available']
  assert out['botAvailable'] is False,'Bot was configured concurrently; inspect before testing delivery'
 elif path.startswith('/api/admin/'):
  assert response.status==404
  out['anonymousDenied']=True
 elif path=='/new/signup/':
  assert response.status==403 and closed.encode() in data and b'<form' not in data
  out['shutdownPreserved']=True
 elif path=='/game.js':
  out['sha256']=hashlib.sha256(data).hexdigest()
  assert out['sha256']=='f5165d20f500885a81b7ee57de767e1759ff44f9a12a3c2a158fb2823c24ad66'
 else:assert response.status==200,path
 return out
paths=assets+['/forgot','/new/forgot/','/forgot/index.html','/api/password-reset/discord/status','/api/admin/discord-recovery','/api/admin/signups','/new/signup/','/new/login/','/game.js']
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:results=list(pool.map(check,paths))
# Invalid payloads cannot send a DM, alter a setting or create an account.
for path,body,expected in [('/api/admin/discord-recovery',{},404),('/api/password-reset/discord/request',{'ticket':'invalid'},400),('/new/signup',{},403),('/signup/',{},403),('/%73ignup',{},403)]:
 response,data=request(path,body)
 assert response.status==expected,(path,response.status,data[:200])
 assert not response.headers.get('Set-Cookie')
 if expected==403:assert closed.encode() in data
 results.append({'path':path,'method':'POST','status':response.status,'invalidPayload':True,'noSessionCookie':True})
for path,method,body,expected in [('/signup','POST','{}',403),('/api/password-reset/discord/status','GET','',200),('/api/admin/discord-recovery','GET','',400)]:
 response,data=request('/api/portable',{'path':path,'method':method,'body':body})
 payload=json.loads(data)
 if expected==400:assert response.status==400
 else:
  assert response.status==200 and payload['status']==expected,(path,payload)
  assert not payload.get('session')
  if path=='/signup':assert closed in payload['body']
  else:assert json.loads(payload['body'])=={'available':False}
 results.append({'path':'/api/portable','innerPath':path,'status':response.status,'innerStatus':payload.get('status'),'noSessionCookie':True})
(root/'qa/recovery109/http-live.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'checks':len(results),'passed':True,'botAvailable':False,'signupShutdownPreserved':True}))
