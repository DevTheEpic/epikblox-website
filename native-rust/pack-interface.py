"""Pack only embedded page resources. Native HUD artwork remains file-addressable."""
import hashlib
import json
from pathlib import Path
import sys

def compact(folder):
    manifest = folder / 'manifest.json'
    document = json.loads(manifest.read_bytes())
    entries = document['files']
    pack = folder / 'interface.pak'
    offsets = {}
    consumed = []
    with pack.open('xb') as output:
        for url, entry in sorted(entries.items()):
            filename = (folder / url.lstrip('/')).resolve()
            if filename.suffix.lower() not in {'.html','.js','.mjs','.css'}:
                continue
            if not filename.is_relative_to(folder.resolve()):
                raise ValueError('Page resource outside bundle')
            data = filename.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            assert len(data) == entry['size'] and digest == entry['sha256']
            if digest not in offsets:
                offsets[digest] = output.tell()
                output.write(data)
            entry['offset'] = offsets[digest]
            consumed.append(filename)
    # Verify every packed byte before modifying the staged distribution.
    with pack.open('rb') as source:
        for entry in entries.values():
            if 'offset' in entry:
                source.seek(entry['offset'])
                assert hashlib.sha256(source.read(entry['size'])).hexdigest() == entry['sha256']
    manifest.write_text(json.dumps(document,separators=(',',':')),encoding='utf-8')
    for name in consumed:
        name.unlink()
    for child in sorted(folder.rglob('*'),key=lambda p:-len(p.parts)):
        if child.is_dir() and not any(child.iterdir()):
            child.rmdir()
    print(f'Packed {len(consumed)} resources into {len(offsets)} distinct payloads.')

if __name__ == '__main__':
    compact(Path(sys.argv[1]))
