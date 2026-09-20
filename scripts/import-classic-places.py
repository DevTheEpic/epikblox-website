"""Import XML RBXL places; retain Lua source and tool provenance without executing uploaded code."""
import xml.etree.ElementTree as E
import pathlib,json,math,re,hashlib,sys,shutil,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
COLORS={1:'f2f3f3',5:'d7c59a',11:'80bbdb',21:'c4281c',23:'0d69ac',24:'f5cd30',26:'1b2a35',28:'287f47',37:'4b974b',45:'b4d2e4',102:'6e99ca',104:'6b327c',105:'e29b40',107:'7d5c46',119:'a4bd47',141:'27462d',149:'161d32',150:'ab9562',192:'694028',194:'a3a2a5',199:'635f62',226:'fdea8d'}
def get(p,k,d=''):return p.findtext("*[@name='%s']"%k,default=d)
def vector(e,default=(0,0,0)):return [float(e.findtext(k)) for k in 'XYZ'] if e is not None else list(default)
def quaternion(cf):
 m=[[float(cf.findtext('R%d%d'%(i,j))) for j in range(3)] for i in range(3)]; t=sum(m[i][i] for i in range(3))
 if t>0:
  s=math.sqrt(t+1)*2;q=[(m[2][1]-m[1][2])/s,(m[0][2]-m[2][0])/s,(m[1][0]-m[0][1])/s,s/4]
 else:
  i=max(range(3),key=lambda i:m[i][i]);j=(i+1)%3;k=(i+2)%3;s=math.sqrt(max(0,1+m[i][i]-m[j][j]-m[k][k]))*2
  q=[0,0,0,(m[k][j]-m[j][k])/s];q[i]=s/4;q[j]=(m[j][i]+m[i][j])/s;q[k]=(m[k][i]+m[i][k])/s
 n=math.sqrt(sum(x*x for x in q));return [round(x/n,7) for x in q]
def import_place(file,slug,title):
 root=E.parse(file).getroot();parts=[];scripts=[];tools=[]
 dest=ROOT/'legacy/places'/slug;dest.mkdir(parents=True,exist_ok=True)
 def walk(item,path):
  p=item.find('Properties');name=get(p,'Name',item.get('class'));path=path+[name];cls=item.get('class')
  if cls in ['Script','LocalScript']:
   source=get(p,'Source'); filename='%02d-%s.lua'%(len(scripts)+1,re.sub(r'[^a-zA-Z0-9_-]','-',name))
   (dest/filename).write_text(source)
   scripts.append({'path':'/'.join(path),'class':cls,'disabled':get(p,'Disabled')=='true','file':filename,'sha256':hashlib.sha256(source.encode()).hexdigest()})
  if cls in ['Tool','HopperBin']:
   tools.append({'name':name,'class':cls,'icon':p.findtext("Content[@name='TextureId']/url"),'properties':E.tostring(p,encoding='unicode')})
  if cls=='Part' and path[0]=='Workspace':
   cf=p.find("CoordinateFrame[@name='CFrame']");color=int(get(p,'BrickColor','194'))
   if color not in COLORS:raise ValueError('Unknown BrickColor '+str(color))
   part={'p':vector(cf),'q':quaternion(cf),'s':vector(p.find("Vector3[@name='size']")),'shape':int(get(p,'shape','1')),'color':'#'+COLORS[color],'alpha':1-float(get(p,'Transparency','0')),'solid':get(p,'CanCollide','true')=='true','surfaces':[int(get(p,face+'Surface','0')) for face in ['Right','Left','Top','Bottom','Back','Front']],'name':name,'anchored':get(p,'Anchored')=='true','group':'/'.join(path[1:-1])}
   if name=='Moon':part['behavior']='moon'
   parts.append(part)
  for child in item.findall('Item'):walk(child,path)
 for item in root.findall('Item'):walk(item,[])
 data={'version':3,'name':title,'gameId':slug,'parts':parts,'spawns':[[0,.55,120],[-12,.55,120],[12,.55,120]],'tools':list(range(1,11)) if slug=='doomspire' else [],'clockHour':11,'beacons':[]}
 for destmap in [ROOT/'epikblox-blank/public/maps'/f'{slug}.json',ROOT/'multiplayer-server/maps'/f'{slug}.json']:destmap.write_text(json.dumps(data,separators=(',',':'))+'\n')
 manifest={'title':title,'sourceFile':file.name,'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'parts':len(parts),'scripts':scripts,'tools':tools,'note':'Lua is preserved verbatim after XML decoding; browser behavior is implemented in multiplayer-server/place-behaviors.js and combat.js.'}
 (dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');shutil.copyfile(file,dest/'original.rbxl')
 download=ROOT/'epikblox-blank/public/assets/places';download.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(download/f'{slug}-source.zip','w',zipfile.ZIP_DEFLATED) as z:
  for f in dest.iterdir():z.write(f,slug+'/'+f.name)
 print(slug,len(parts),'map parts,',len(scripts),'Lua scripts,',len(tools),'tools')
if __name__=='__main__':
 upload=pathlib.Path(sys.argv[1]);import_place(upload/'2006 - DoomSpire and Towers.rbxl','doomspire','DoomSpire and Towers');import_place(upload/'2007 - OH NOES! The moon is falling!.rbxl','moon-falling','OH NOES! The moon is falling!')
