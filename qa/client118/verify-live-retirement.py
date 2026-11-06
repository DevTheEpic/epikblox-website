import urllib.request,urllib.error,json,concurrent.futures
from pathlib import Path
site='https://epikblox-website.justusguy421.workers.dev'
clients={'oldNative':'EpikbloxApp/Desktop/1.290.11419 EpikbloxNative/0.2.0','oldElectron':'EpikbloxApp/Desktop/1.290.11418','newNative':'EpikbloxApp/Desktop/1.290.11424 EpikbloxNativeShell/0.3.1','browser':'Mozilla/5.0'}
def check(item):
 name,ua=item;r=urllib.request.Request(site+'/api/multiplayer-ticket?game=fencing',data=b'{}',method='POST',headers={'User-Agent':ua,'Origin':site,'Content-Type':'application/json'})
 try:
  with urllib.request.urlopen(r,timeout=30)as res:status,body=res.status,res.read()
 except urllib.error.HTTPError as e:status,body=e.code,e.read()
 data=json.loads(body);assert status==(401 if name=='newNative' else 426),(name,status,data)
 if name!='newNative':assert data['code']=='CLIENT_UPDATE_REQUIRED'
 return name,{'status':status,'code':data.get('code'),'error':data.get('error')}
with concurrent.futures.ThreadPoolExecutor(max_workers=4)as pool:results=dict(pool.map(check,clients.items()))
report={'retiredClientsCannotObtainNewTickets':True,'newNativeStillRequiresAuthentication':True,'results':results,'alreadyConnectedSessionsForciblyTerminated':False}
Path(__file__).with_name('live-retirement-verification.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
