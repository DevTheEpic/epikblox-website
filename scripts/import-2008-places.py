import sys,pathlib,json,xml.etree.ElementTree as E,hashlib,zipfile,shutil,urllib.parse
ROOT=pathlib.Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
from importlib import import_module
base=import_module('import-classic-places');base.COLORS.update({2:'a1a5a2',25:'624732',208:'e5e4df'})
OUT=pathlib.Path(sys.argv[1]);sources=json.loads((ROOT/'legacy/places/2008-sources.json').read_text())
info={'midnight-sword-fight':('Midnight Sword Fight','BADGRAPHIX','2008-05-04',[2],0),'fencing':('Fencing','Stickmasterluke','2008',[2],14),'speeding-wall':('Be Crushed by a Speeding Wall!','NintendoZACHERY','2008-01-07',[],14)}
for source in sources:
 slug=source['slug'];title,author,date,tools,hour=info[slug];file=OUT/(slug+'.rbxl')
 raw=file.read_bytes();assert hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()==source['sha'], 'Archive blob hash mismatch'
 # Reuse the lossless source extraction, then add actual SpawnLocations, Seats and behavior metadata.
 base.import_place(file,slug,title);root=E.parse(file).getroot();parts=[];spawns=[]
 def walk(item,path=[]):
  pr=item.find('Properties');name=base.get(pr,'Name',item.get('class'));path=path+[name];cls=item.get('class')
  if cls in ['Part','SpawnLocation','Seat'] and path[0]=='Workspace':
   cf=pr.find("CoordinateFrame[@name='CFrame']");size=base.vector(pr.find("Vector3[@name='size']"));position=base.vector(cf);color=int(base.get(pr,'BrickColor','194'))
   p={'p':position,'q':base.quaternion(cf),'s':size,'shape':int(base.get(pr,'shape','1')),'color':'#'+base.COLORS[color],'alpha':1-float(base.get(pr,'Transparency','0')),'solid':base.get(pr,'CanCollide','true')=='true','anchored':base.get(pr,'Anchored')=='true','surfaces':[int(base.get(pr,f+'Surface','0')) for f in ['Right','Left','Top','Bottom','Back','Front']],'name':name,'group':'/'.join(path[1:-1])}
   if cls=='SpawnLocation':spawns.append([position[0],position[1]+size[1]/2+.15,position[2]])
   if slug=='midnight-sword-fight':
    if name=='Disappearing Brick':p['behavior']='disappearing'
    if name=='Pad' and any('HealPadScript'==base.get(c.find('Properties'),'Name') for model in root.iter('Item') if model.get('class')=='Model' and item in list(model) for c in model.findall('Item')):p['behavior']='heal-pad'
   if slug=='fencing' and name=='Button':p['behavior']='fencing-pad'
   if slug=='speeding-wall':
    # Original admin-operated invisible gates otherwise trap ordinary visitors away from start buttons.
    if name in ['ButtonDoor2','ButtonDoor3'] and p['alpha']==0:p['solid']=False
    if name in ['Go','Go2'] and 'wall' in path:p['behavior']='wall-button'
    if name=='Engine' and 'wall' in path:p['behavior']='speeding-wall'
    if name in ['Lava']:p['behavior']='kill'
    for script in item.findall("Item[@class='Script']"):
     txt=base.get(script.find('Properties'),'Source');match=__import__('re').search(r'modelname\s*=\s*"([^"]+)"',txt)
     if match:p['portalTarget']=match[1];p['behavior']='classic-portal'
   parts.append(p)
  for c in item.findall('Item'):walk(c,path)
 for item in root.findall('Item'):walk(item)
 data={'version':3,'name':title,'gameId':slug,'parts':parts,'spawns':spawns,'tools':tools,'clockHour':hour,'beacons':[]}
 for d in ['epikblox-blank/public/maps','multiplayer-server/maps']:(ROOT/d/(slug+'.json')).write_text(json.dumps(data,separators=(',',':'))+'\n')
 dest=ROOT/'legacy/places'/slug;manifest=json.loads((dest/'manifest.json').read_text());manifest.update({'author':author,'archiveDate':date,'parts':len(parts),'archiveRepository':'MisoNotSoupx/Old-Roblox-Place-Archive','archiveTree':'b817aef0eaf77d3382acacdc8f22537e54c76822','archivePath':source['path'],'sourceUrl':'https://github.com/MisoNotSoupx/Old-Roblox-Place-Archive/blob/b817aef0eaf77d3382acacdc8f22537e54c76822/'+urllib.parse.quote(source['path']), 'runtimeTools':tools})
 (dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
 with zipfile.ZipFile(ROOT/'epikblox-blank/public/assets/places'/(slug+'-source.zip'),'w',zipfile.ZIP_DEFLATED) as z:
  for f in sorted(dest.iterdir()):z.write(f,slug+'/'+f.name)
 print(slug,'imported',len(parts),'parts and',len(spawns),'original spawn pads')
