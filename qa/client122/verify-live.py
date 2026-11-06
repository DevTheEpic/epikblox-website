from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import subprocess,json,hashlib
root=Path(__file__).resolve().parents[2]
site='https://epikblox-website.justusguy421.workers.dev'
def get(path):
 result=subprocess.run(['curl','-fsSL','--retry','2','--max-time','60',site+path],capture_output=True,check=True)
 return result.stdout
feed=json.loads(get('/native-desktop/updates/latest.json'))
assert feed==json.loads((root/'stage122/update-feed.json').read_text())
manifest=get(feed['manifest']['path'])
assert hashlib.sha256(manifest).hexdigest()==feed['manifest']['sha256']
release=json.loads(get('/download/windows.json'))
assert release==json.loads((root/'stage122/installer.json').read_text())
with ThreadPoolExecutor(max_workers=3)as pool:parts=list(pool.map(lambda p:get(p['path']),release['parts']))
installer=b''.join(parts)
assert len(installer)==release['size'] and hashlib.sha256(installer).hexdigest()==release['sha256']
assert installer==(root/'native-desktop/build/EpikBlox-0.3.4-Setup.exe').read_bytes()
assert b'1.290.11427' in get('/download/latest.yml')
for p in ['/native-desktop/latest.json','/native-preview/latest.json','/native/latest.json']:assert json.loads(get(p))['version']=='0.3.4'
for p in ['/new/bobux/','/bobux/']:
 html=get(p).decode();assert html.count('disabled>Unavailable</button>')==6
 assert 'data-bobux="400"><span class="bobux-best-value bobux-most-popular">Most Popular</span>' in html
 assert 'data-bobux="5000"><span class="bobux-best-value">Best Value</span>' in html
 assert '$4.99' in html
assert ('/download/Epikblox-'+release['sha256']+'.exe').encode() in get('/new/download/')
report={'release':'0.3.4','publicInstallerBytesVerified':len(installer),'publicInstallerSha256':release['sha256'],'fileUpdateManifestVerified':True,'updateFeedsCorrect':True,'bobuxRibbonsVerified':True,'downloadButtonUpdated':True,'windowsHandsOn':False}
(root/'qa/client122/live-delivery-results.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
