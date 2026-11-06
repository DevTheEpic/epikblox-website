from pathlib import Path
from PIL import Image
import json, hashlib

root = Path(__file__).resolve().parents[1]
path = root / 'dist/img/Surfaces-E101.png'
atlas = Image.open(path).convert('RGBA')
previous = Image.open(root / 'reference/surfaces101/before.png').convert('RGBA')
assert atlas.size == previous.size == (128, 2560)
diffuse = atlas.crop((0, 0, 128, 1280)).tobytes()
other_normals = atlas.crop((0, 1792, 128, 2560)).tobytes()
atlas.paste(previous.crop((0, 1280, 128, 1792)), (0, 1280))
assert atlas.crop((0, 0, 128, 1280)).tobytes() == diffuse
assert atlas.crop((0, 1792, 128, 2560)).tobytes() == other_normals
for rel in ['dist/img/Surfaces-E101.png', 'epikblox-blank/public/img/Surfaces-E101.png']:
    atlas.save(root / rel, optimize=True)
provenance_path = root / 'reference/surfaces101/PROVENANCE.json'
provenance = json.loads(provenance_path.read_text())
provenance['normals'] = 'Release102 restores the original raised-stud and recessed-inlet normals from before.png; diffuse artwork and other bands remain unchanged.'
provenance_path.write_text(json.dumps(provenance, indent=2) + '\n')
print(json.dumps({'diffuseUnchanged': True, 'otherNormalsUnchanged': True, 'priorReliefRestoredExactly': True, 'atlasSha256': hashlib.sha256(path.read_bytes()).hexdigest()}))
