"""Finalize and verify the private Direct3D package on a Windows packaging worker."""
import hashlib, json, os, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path

native = Path(__file__).resolve().parent
base, payload, output = map(lambda s: Path(s).resolve(),sys.argv[1:])
manifest = json.loads((payload/'renderer-manifest.json').read_text())
def sha(p):
    with p.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
assert sha(base) == manifest['baseSha256'] == '16512d61dfb69f93f117e6ec2e4741551d1abb5b516ca6c42779d5b26ed9db69'
output.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory() as td:
    workspace=Path(td)
    src=workspace/'native-rust'
    release=src/'release'
    app=release/'bundle'
    with zipfile.ZipFile(base) as original:
        original.extractall(app)
    for name,expected in manifest['files'].items():
        f=payload/'overlay'/name
        assert sha(f)==expected
        target=app/name
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(f,target)
    rt=app/'UserData/Runtime'
    ini=rt/'EpikBlox.ini'
    text=ini.read_text()
    assert 'bundle=0' in text
    ini.write_text(text+'rendererTrial=Direct3D12\n')
    notices=rt/'licenses/Mesa-D3D12'
    shutil.copytree(native/'direct3d12-notices',notices,dirs_exist_ok=True)
    assert sha(rt/'dxil.dll')=='64be2368211d257a038a7d4ea6bb3e24c878eb8d588c7b8414fccf759b69c2ac', 'DXIL runtime differs from the tested release'
    terms=(notices/'DXIL-LICENSE-MS.txt').read_bytes().replace(b'\r\n',b'\n')
    assert hashlib.sha256(terms).hexdigest()=='e249948c6c7b0007e90638ad749d0e89c84634dcc8c28436a52b8b2dbce4a31e', 'Missing DXIL binary terms'
    icon=workspace/'native-desktop/assets/source/icon.ico'
    icon.parent.mkdir(parents=True)
    shutil.copyfile(rt/'assets/icon.ico',icon)
    script=src/'bundle-uninstaller.nsi'
    shutil.copyfile(native/script.name,script)
    lines=[]
    for f in sorted(app.rglob('*'),key=lambda p:(p.is_dir(),-len(p.parts),str(p))):
        rel=str(f.relative_to(app))
        if rel=='Uninstall.exe': continue
        assert not any(c in rel for c in '$"\n\r')
        lines.append(f' {"RMDir" if f.is_dir() else "Delete"} "$INSTDIR\\{rel}"')
    (release/'uninstall-files.nsh').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    nsis=shutil.which('makensis') or str(Path(os.environ['ProgramFiles(x86)'])/'NSIS/makensis.exe')
    subprocess.run([nsis,'/V2','/DEPIK_D3D12_TRIAL',str(script)],cwd=src,check=True)
    (app/'Uninstall.exe').unlink()
    subprocess.run([str(release/'MakeUninstaller.exe'),'/S'],check=True)
    assert (app/'Uninstall.exe').read_bytes()[:2]==b'MZ'
    package=output/'EpikBlox-Direct3D12-Windows.zip'
    with zipfile.ZipFile(package,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as archive:
        for f in sorted(app.rglob('*')):
            if f.is_file() or f==app/'UserData/Profile':archive.write(f,f.relative_to(app))
    summary={'baseSha256':sha(base),'packageSha256':sha(package),'engineSha256':sha(rt/'EpikBlox.exe'),'rendererFiles':{name:sha(app/name) for name in manifest['files']},'uninstallerSha256':sha(app/'Uninstall.exe')}
    # In-place NSIS silent removal in this disposable directory. Preserve neighbors and a stand-in shared profile.
    shared=workspace/'local/EpikBloxClient/UserData/keep.txt';shared.parent.mkdir(parents=True);shared.write_text('shared')
    keep=app/'keep-my-file.txt';keep.write_text('unrelated')
    env={**os.environ,'LOCALAPPDATA':str(workspace/'local')}
    subprocess.run([str(app/'Uninstall.exe'),'/S','_?='+str(app)],env=env,cwd=workspace,check=True,timeout=45)
    assert shared.read_text()=='shared' and keep.read_text()=='unrelated'
    # The in-place NSIS test process cannot unlink its own running image.
    assert all(p.name in ('Uninstall.exe',keep.name) for p in app.rglob('*')), 'Trial files left behind'
    (output/'manifest.json').write_text(json.dumps(summary,indent=2))
    print('Direct3D 12 package and portable uninstall verified:',summary['packageSha256'])
