"""Export the retained browser R6 dances and equipped models to native data files."""
from pathlib import Path
import json
import struct
import sys

def write_glb(target, document, binary):
    document['buffers'] = [{'byteLength': len(binary)}]
    encoded = json.dumps(document, separators=(',', ':')).encode()
    encoded += b' ' * (-len(encoded) % 4)
    binary += bytes(-len(binary) % 4)
    target.write_bytes(struct.pack('<4sII', b'glTF', 2, 28+len(encoded)+len(binary)) +
                       struct.pack('<I4s', len(encoded), b'JSON') + encoded +
                       struct.pack('<I4s', len(binary), b'BIN\0') + binary)

def textured_tool(source, stem, texture, output):
    if source.suffix == '.glb':
        packed = source.read_bytes()
        length = struct.unpack_from('<I', packed, 12)[0]
        doc = json.loads(packed[20:20+length])
        binary = bytearray(packed[28+length:28+length+doc['buffers'][0]['byteLength']])
        # Browser game.js assigns TextureLoader images, whose V axis is flipped
        # compared with glTF's embedded base-color textures.
        index = doc['meshes'][0]['primitives'][0]['attributes']['TEXCOORD_0']
        accessor = doc['accessors'][index]
        view = doc['bufferViews'][accessor['bufferView']]
        assert accessor['type']=='VEC2' and accessor['componentType']==5126
        first = view.get('byteOffset',0)+accessor.get('byteOffset',0)+4
        for i in range(accessor['count']):
            offset = first+i*view.get('byteStride',8)
            struct.pack_into('<f',binary,offset,1-struct.unpack_from('<f',binary,offset)[0])
    else:
        geometry = json.loads(source.read_text())
        binary = bytearray()
        doc = {'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],
               'nodes':[{'name':stem,'mesh':0}],'bufferViews':[],'accessors':[],
               'meshes':[{'primitives':[{'attributes':{}}]}]}
        for key, attribute, width in [('positions','POSITION',3),('normals','NORMAL',3),('uv','TEXCOORD_0',2)]:
            values = geometry[key]
            if width==2: values = [v if i%2==0 else 1-v for i,v in enumerate(values)]
            count = len(values)//width
            assert count>0 and count*width==len(values)
            view = {'buffer':0,'byteOffset':len(binary),'byteLength':len(values)*4,'target':34962}
            a = {'bufferView':len(doc['bufferViews']),'componentType':5126,'count':count,'type':'VEC'+str(width)}
            if key=='positions':
                a['min']=[min(values[i::width]) for i in range(width)]
                a['max']=[max(values[i::width]) for i in range(width)]
            doc['meshes'][0]['primitives'][0]['attributes'][attribute]=len(doc['accessors'])
            doc['bufferViews'].append(view)
            doc['accessors'].append(a)
            binary.extend(struct.pack('<%sf'%len(values),*values))
    binary.extend(bytes(-len(binary)%4))
    image=texture.read_bytes()
    doc['images']=[{'bufferView':len(doc['bufferViews']),'mimeType':'image/png'}]
    doc['bufferViews'].append({'buffer':0,'byteOffset':len(binary),'byteLength':len(image)})
    doc['textures']=[{'source':0}]
    doc['materials']=[{'pbrMetallicRoughness':{'baseColorTexture':{'index':0},'metallicFactor':0,'roughnessFactor':.65}}]
    binary.extend(image)
    for mesh in doc['meshes']:
        for primitive in mesh['primitives']: primitive['material']=0
    write_glb(output,doc,binary)

def export(source,out):
    assets=source/'assets'
    rig_path=out/'avatar-rig.json'
    rig=json.loads(rig_path.read_text())
    node_index={n['name']:i for i,n in enumerate(rig['nodes'])}
    for dance in json.loads((assets/'animations/r6-dances.json').read_text())['clips']:
        channels=[]
        for t in dance['tracks']:
            bone,attribute=t['name'].rsplit('.',1)
            if bone not in node_index: continue
            key,width={'position':('translation',3),'quaternion':('rotation',4)}[attribute]
            values=t['values']
            assert len(values)==width*len(t['times'])
            channels.append({'node':node_index[bone],'path':key,'times':t['times'],
                             'values':[values[i:i+width] for i in range(0,len(values),width)]})
        assert channels
        rig['clips'][dance['name']]={'duration':dance['duration'],'channels':channels}
    rig_path.write_text(json.dumps(rig,separators=(',',':')))
    gear=out/'gear'
    gear.mkdir(exist_ok=True)
    for slot,model,texture in [(1,'rocketlauncher.glb','rocketlaunchertex.png'),(2,'sword.glb','SwordTexture.png'),
            (3,'slingshot.glb','SlingshotTexture.png'),(5,'timebomb.json','bombtex.png'),
            (6,'PaintballGun.json','PaintballGunTex128.png'),(7,'trowel.json','TrowelTexture.png')]:
        textured_tool(assets/'2008'/model,model.rsplit('.',1)[0],assets/'2008'/texture,gear/f'{slot}.glb')
    for slot,relative in [(11,'boombox/music-radio.glb'),(12,'epikcola/epikcola.glb')]:
        (gear/f'{slot}.glb').write_bytes((assets/relative).read_bytes())
if __name__=='__main__':
    export(Path(sys.argv[1]),Path(sys.argv[2]))
