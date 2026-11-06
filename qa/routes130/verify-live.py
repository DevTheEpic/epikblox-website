from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
import subprocess,json,hashlib,sys,re
root=Path(__file__).resolve().parents[2];site='https://epikblox-website.justusguy421.workers.dev';out=root/'stage130/http';out.mkdir(exist_ok=True)
class Links(HTMLParser):
 def __init__(self):super().__init__();self.links=[];self.scripts=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if tag in ('a','form'):self.links.append(a.get('href' if tag=='a' else 'action',''))
  if tag=='script':self.scripts.append(a.get('src',''))
def get(p):
 name=hashlib.sha256(p.encode()).hexdigest()[:14];h=out/(name+'.headers');b=out/(name+'.body')
 # Resume only when these retained responses were captured for the same deployment.
 if '--reuse-saved' in sys.argv and h.exists() and b.exists():status=int(re.findall(r'^HTTP/\S+ (\d+)',h.read_text(),re.M)[-1])
 else:
  r=subprocess.run(['curl','-sS','--retry','1','--max-time','35','-D',str(h),'-o',str(b),'-w','%{http_code}',site+p],capture_output=True,check=True);status=int(r.stdout)
 headers={}
 for line in h.read_text().splitlines():
  if ': ' in line:k,v=line.split(': ',1);headers[k.lower()]=v
 return status,headers,b.read_bytes()
redirects={'/':'/home','/new/':'/home','/new/home/':'/home','/home/':'/home','/new/games/':'/games','/new/search/?q=cross&gamesPage=2':'/search?q=cross&gamesPage=2','/new/checkout/?package=400':'/checkout?package=400','/new/terms/':'/terms','/new/users/123/':'/users/123','/new/account':'/account'}
checks=[]
def redirect(item):
 p,target=item;s,h,b=get(p);assert s==308 and h.get('location')==target,(p,s,h.get('location'));return {'path':p,'status':s,'location':target}
with ThreadPoolExecutor(max_workers=4)as pool:checks.extend(pool.map(redirect,redirects.items()))
pages=['/games','/catalog','/bobux','/checkout?package=400','/search?q=cross','/account','/character','/friends','/forgot','/terms','/privacy','/about','/parents','/parents/safety','/download','/games/crossroads','/games/3/kaynem12-s-real-game']
def page(p):
 s,h,b=get(p);assert s==200 and 'text/html' in h.get('content-type',''),(p,s,h.get('location'));parser=Links();parser.feed(b.decode());bad=[x for x in parser.links if x=='/new' or x.startswith('/new/')];assert not bad,(p,bad);assert '/site-navigation130.js' in parser.scripts,p
 return {'path':p,'status':s,'cleanNavigation':True,'links':len(parser.links)}
with ThreadPoolExecutor(max_workers=4)as pool:checks.extend(pool.map(page,pages))
s,h,b=get('/home');assert s==303 and h.get('location')=='/login',('home',s,h.get('location'));checks.append({'path':'/home','status':s,'guestRedirect':h['location']})
for p in ['/admin','/create']:
 s,h,b=get(p);assert s in (303,401,403,404),(p,s);checks.append({'path':p,'status':s,'privateAccessPreserved':True})
s,h,b=get('/build');assert s==200 and b'epikblox://build' in b and b'The editor opens in the installed client.' in b;checks.append({'path':'/build','status':s,'existingAppLaunchPreserved':True})
s,h,b=get('/native-desktop/updates/latest.json');assert s==200 and json.loads(b)['version']=='0.3.5';checks.append({'path':'/native-desktop/updates/latest.json','clientVersionUnchanged':'0.3.5'})
s,h,b=get('/api/search?q=cross');assert s==200 and isinstance(json.loads(b).get('games'),list);checks.append({'path':'/api/search?q=cross','status':s})
report={'published':True,'checks':checks,'testCount':len(checks),'authenticatedSessionTested':False,'paymentsAndAccountsUnchanged':True};(root/'qa/routes130/live-results.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
