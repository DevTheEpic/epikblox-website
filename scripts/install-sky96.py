"""Pack the user's six unmodified sky faces into the existing engine layout."""
from pathlib import Path
import hashlib
import json
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'reference/day-sky96/upload.png'
image = Image.open(SOURCE).convert('RGBA')
assert image.size == (2048, 1536), image.size
side = 512
packed = Image.new('RGBA', image.size, (255, 255, 255, 255))
# User cross: top/bottom above/below column 1. Engine cross: column 2.
# The horizontal strip is cyclic; shift it right once, preserving orientation.
placements = [((c, 1), ((c + 1) % 4, 1)) for c in range(4)]
placements += [((1, 0), (2, 0)), ((1, 2), (2, 2))]
for (sx, sy), (dx, dy) in placements:
    tile = image.crop((sx * side, sy * side, (sx + 1) * side, (sy + 1) * side))
    packed.paste(tile, (dx * side, dy * side))
    assert packed.crop((dx * side, dy * side, (dx + 1) * side, (dy + 1) * side)).tobytes() == tile.tobytes()
for rel in ['src/Plain Sky.png', 'epikblox-blank/public/src/Plain Sky.png', 'dist/src/Plain Sky.png']:
    dest = ROOT / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    packed.save(dest, optimize=True)
# Preserve the thumbnail decoder's existing memory limit. Resize each face on
# its own, so unused cross space cannot bleed into the sky at smaller sizes.
thumb = Image.new('RGBA', (1024, 768), (255, 255, 255, 255))
for _, (dx, dy) in placements:
    tile = packed.crop((dx * side, dy * side, (dx + 1) * side, (dy + 1) * side))
    thumb.paste(tile.resize((256, 256), Image.Resampling.LANCZOS), (dx * 256, dy * 256))
for rel in ['epikblox-blank/public/thumbnail-textures/day.png', 'dist/thumbnail-textures/day.png']:
    thumb.save(ROOT / rel, optimize=True)
provenance = {'release': 96, 'source': 'User-uploaded image(20261028-040835).png', 'sourceLibraryId': 'libfile_c0b941b2f7ec8191a8d038eedb995d45', 'sourceSHA256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(), 'originalSize': list(image.size), 'faceSize': side, 'placements': placements, 'artwork': 'All six faces preserved pixel-for-pixel; only atlas cell locations changed.', 'thumbnailSize': list(thumb.size), 'nightSky': 'unchanged'}
(ROOT / 'reference/day-sky96/PROVENANCE.json').write_text(json.dumps(provenance, indent=2) + '\n')
print(json.dumps(provenance))
