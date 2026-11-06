from pathlib import Path
from PIL import Image
import hashlib, json

ROOT = Path(__file__).resolve().parents[1]
ref = ROOT / 'reference/surfaces101'
before = Image.open(ref / 'before.png').convert('RGBA')
edited = Image.open(ref / 'centered-edit.png').convert('RGBA')
supplied = Image.open(ref / 'supplied.png').convert('RGBA')
atlas = before.copy()
cell = 64
stud = edited.resize((cell, cell), Image.Resampling.LANCZOS,
                     box=(0, 0, edited.width / 4, edited.height / 4))
inlet = supplied.resize((cell, cell), Image.Resampling.LANCZOS,
                       box=(256, 0, 384, 128))
for section, tile in enumerate([stud, inlet]):
    for row in range(4):
        for col in range(2):
            atlas.paste(tile, (col * cell, section * cell * 4 + row * cell))
for rel in ['dist/img/Surfaces-E101.png', 'epikblox-blank/public/img/Surfaces-E101.png']:
    dest = ROOT / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(dest, optimize=True)
for rel in ['dist/thumbnail-textures/surfaces.png', 'epikblox-blank/public/thumbnail-textures/surfaces.png']:
    atlas.crop((0, 0, 128, 1280)).save(ROOT / rel, optimize=True)
(ref / 'PROVENANCE.json').write_text(json.dumps({
    'sourceLibraryId': 'libfile_4f375bf390c8819198facc6653aa6e26',
    'edit': 'Built-in image editing: center identical angular E marks within the supplied studs, preserving the style.',
    'runtimeStud': 'One centered edited cell repeated identically; no per-stud position variation.',
    'runtimeInlet': 'First inlet cell from the original uploaded image, resampled for the existing 64px cell density.',
    'normals': 'Release102 restores the original raised-stud and recessed-inlet normals from before.png; diffuse artwork and other bands remain unchanged.',
    'sha256': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in [ref/'supplied.png',ref/'centered-edit.png']},
}, indent=2) + '\n')

skyref = ROOT / 'reference/sky101'
placements = {'lf': (3, 1, 0), 'rt': (1, 1, 0), 'up': (2, 0, 270),
              'dn': (2, 2, 90), 'ft': (2, 1, 0), 'bk': (0, 1, 0)}
for size, destinations in [
    (512, ['src/Plain Sky.png', 'epikblox-blank/public/src/Plain Sky.png', 'dist/src/Plain Sky.png']),
    (256, ['epikblox-blank/public/thumbnail-textures/day.png', 'dist/thumbnail-textures/day.png']),
]:
    cross = Image.new('RGBA', (size*4, size*3), (255, 255, 255, 255))
    for name, (column, row, rotation) in placements.items():
        face = Image.open(skyref / ('sky512_' + name + '.tex')).convert('RGBA')
        face = face.rotate(rotation).resize((size, size), Image.Resampling.LANCZOS)
        cross.paste(face, (column*size, row*size))
    for rel in destinations:
        dest = ROOT / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        cross.save(dest, optimize=True)
(skyref / 'PROVENANCE.json').write_text(json.dumps({
    **json.loads((skyref/'download.json').read_text()),
    'archivedBuild': '2016 RCCService 0.256.0.17523',
    'verification': 'Original DDS files from the archived build. Current official Sky documentation confirms the six default filenames; archive year attribution is the archive catalog, not a recovered signed release manifest.',
    'documentation': 'https://create.roblox.com/docs/reference/engine/classes/Sky',
    'packing': placements, 'faceSize': 512, 'thumbnailFaceSize': 256,
    'orientation': json.loads((skyref/'orientation.json').read_text()),
    'conversion': 'DDS decoded, rotated to engine coordinates, downsampled per face; no generated sky artwork.',
    'sunMoonNight': 'Unchanged',
}, indent=2) + '\n')
print('Packed E studs, original inlets and archived 2016 sky into existing texture layouts.')
