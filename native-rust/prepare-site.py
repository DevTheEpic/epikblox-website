"""Fetch the signed page renderer loader and official per-user bootstrapper."""
import base64, hashlib, json, urllib.request, zipfile
from pathlib import Path

SDK='1.0.4314.35'
out=Path(__file__).resolve().parent/'site-tools';out.mkdir(exist_ok=True)
def download(url,path):
    with urllib.request.urlopen(url,timeout=120) as source,path.open('wb') as target:
        while block:=source.read(1024*1024):target.write(block)
    return path
def read_json(url):
    with urllib.request.urlopen(url,timeout=60) as response:return json.load(response)
archive=download(f'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{SDK}/microsoft.web.webview2.{SDK}.nupkg',out/'sdk.zip')
registration=read_json(f'https://api.nuget.org/v3/registration5-semver1/microsoft.web.webview2/{SDK}.json')
catalog=registration['catalogEntry']
if not isinstance(catalog,str) or not catalog.startswith('https://api.nuget.org/v3/catalog0/'):raise RuntimeError('Invalid WebView2 catalog address.')
metadata=read_json(catalog)
if metadata.get('packageHashAlgorithm')!='SHA512' or base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()!=metadata.get('packageHash'):raise RuntimeError('WebView2 SDK checksum mismatch.')
with zipfile.ZipFile(archive) as package:(out/'WebView2Loader.dll').write_bytes(package.read('build/native/x64/WebView2Loader.dll'))
download('https://go.microsoft.com/fwlink/p/?LinkId=2124703',out/'MicrosoftEdgeWebview2Setup.exe')
for name in ('WebView2Loader.dll','MicrosoftEdgeWebview2Setup.exe'):
    if (out/name).read_bytes()[:2]!=b'MZ':raise RuntimeError('Invalid Windows page-renderer dependency: '+name)
print('Verified WebView2 loader; downloaded Microsoft runtime bootstrapper.')
