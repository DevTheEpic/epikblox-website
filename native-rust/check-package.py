from pathlib import PurePosixPath, Path
import hashlib
import json
import zipfile

file = Path(__file__).resolve().parent / 'release/EpikBlox-0.4.3-Portable.zip'
with zipfile.ZipFile(file) as archive:
    names = set(archive.namelist())
    for name in names:
        path = PurePosixPath(name)
        assert not path.is_absolute() and '..' not in path.parts, 'Unsafe package path'
        assert path.suffix.lower() not in ('.html', '.js', '.wasm'), 'Unexpected browser asset'
        assert not any(part.lower().startswith('node_modules') for part in path.parts), 'Unexpected Node dependency'
    for dependency in ['WebView2Loader.dll','MicrosoftEdgeWebview2Setup.exe']:
        assert archive.read('EpikBlox/'+dependency)[:2]==b'MZ','Website renderer dependency is missing'
    manifest = json.loads(archive.read('EpikBlox/assets/manifest.json'))
    for entry in manifest['files']:
        data = archive.read('EpikBlox/assets/' + entry['path'])
        assert len(data) == entry['size'], 'Asset size mismatch: ' + entry['path']
        assert hashlib.sha256(data).hexdigest() == entry['sha256'], 'Asset checksum mismatch: ' + entry['path']
    exe = archive.read('EpikBlox/EpikBlox.exe')
    assert exe[:2] == b'MZ', 'Windows executable is missing'
    print(f'Windows portable verified: {len(manifest["files"])} native game assets; live website page renderer included.')
