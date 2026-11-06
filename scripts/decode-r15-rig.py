"""Extract original 2017 R15 dimensions and RigAttachments without authored poses."""
from pathlib import Path
import xml.etree.ElementTree as E,json
root=Path(__file__).resolve().parents[1]/'reference/r15-85'
def vec(e):return [float(e.findtext(x)) for x in ['X','Y','Z']]
def frame(e):return {'position':vec(e),'rotation':[float(e.findtext('R'+str(i)+str(j))) for i in range(3) for j in range(3)]}
out={}
for i in E.parse(root/'characterR15.rbxm').getroot().iter('Item'):
 if i.get('class') not in ['Part','MeshPart']:continue
 p=i.find('Properties');name=p.findtext('string[@name="Name"]');part={'name':name,'size':vec(p.find('Vector3[@name="size"]')),'frame':frame(p.find('CoordinateFrame[@name="CFrame"]')),'attachments':{}}
 mesh=p.find('Content[@name="MeshID"]/url');part['mesh']=mesh.text.split('id=')[1] if mesh is not None else 'head' if name=='Head' else None
 for a in i.findall('Item'):
  if a.get('class')=='Attachment':
   ap=a.find('Properties');part['attachments'][ap.findtext('string[@name="Name"]')]=frame(ap.find('CoordinateFrame[@name="CFrame"]'))
 out[name]=part
(root/'rig.json').write_text(json.dumps(out,separators=(',',':')))
print('Extracted',len(out)-1,'body parts')
