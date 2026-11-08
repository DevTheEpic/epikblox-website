"""Compare the shipped renderers with shadow casting as the only scene variable."""
from pathlib import Path
import sys
from PIL import Image, ImageChops, ImageStat
import json

root=Path(sys.argv[1])
roles={}
for role in ['Player','Studio']:
    directory=max(root.glob('Lighting-'+role+'-*'),key=lambda p:p.stat().st_mtime)
    roles[role]=directory
    for kind in ('sun','moon','point','spot','surface'):
        a,b=[Image.open(directory/f'{kind}-{state}.png').convert('RGB') for state in ('clear','shadow')]
        # Only darker pixels count. Color changes in the sky or raster noise are insufficient.
        delta=ImageChops.subtract(a,b)
        count=sum(delta.convert('L').histogram()[9:])
        if count<a.width*a.height*.0004:raise RuntimeError(f'{role} {kind} shadow changes too few pixels: {count}')
        print(role,kind,count,'darkened pixels')
    print(role,json.loads((directory/'lighting.json').read_text())['cases'][-6:])
for name in ('sun-shadow','moon-shadow','point-shadow','spot-shadow','surface-shadow','low','balanced','high'):
    a,b=(Image.open(d/(name+'.png')).convert('RGB') for d in roles.values())
    assert a.size==b.size
    error=max(ImageStat.Stat(ImageChops.difference(a,b)).mean)
    if error>1:raise RuntimeError(f'{name}: Player/Studio mean channel error {error}')
    print(name,'Player/Studio mean channel error',round(error,3))
