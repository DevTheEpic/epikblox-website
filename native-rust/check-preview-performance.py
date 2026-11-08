"""Compare both shipping executables to the previous preview on the same Windows runner."""
import json
from pathlib import Path
import sys
from PIL import Image, ImageChops, ImageOps, ImageStat

baseline, candidate = map(Path, sys.argv[1:])
cases = ('sun-clear','sun-shadow','moon-clear','moon-shadow','point-clear','point-shadow',
         'spot-clear','spot-shadow','surface-clear','surface-shadow','low','balanced','high')
summary={}
def profile(root,role):
    dirs=list(root.glob('Lighting-'+role+'-*'))
    if len(dirs)!=1: raise RuntimeError(f'Expected one profile for {root.name} {role}, got {len(dirs)}')
    data=json.loads((dirs[0]/'lighting.json').read_bytes())
    assert data['role']==role and data['targetOs']=='windows'
    return dirs[0],{case['case']:case for case in data['cases']}
for role in ('Player','Studio'):
    old,old_times=profile(baseline,role)
    new,new_times=profile(candidate,role)
    measurements={}
    for name in cases:
        a,b=[Image.open(root/(name+'.png')).convert('RGB') for root in (old,new)]
        assert a.size==b.size
        delta=ImageChops.difference(a,b)
        average=max(ImageStat.Stat(delta).mean)
        # A large missing object can disappear into the screen-wide mean. Also
        # bound the fraction of pixels with a visible per-channel difference.
        red,green,blue=delta.split()
        histogram=ImageChops.lighter(red,ImageChops.lighter(green,blue)).histogram()
        changed=sum(histogram[16:])/(a.width*a.height)
        # The voxel renderer and filtered studs intentionally change the previous
        # preview's pixels. Shadow coverage and parity use the paired current-build
        # captures. Keep the prior images here for inspection and timing comparisons.
        measurements[name]={'maxMeanChannelDifference':average,'fractionOver15':changed,'width':a.width,'height':a.height}
    timings={}
    for quality in ('low','balanced','high'):
        key='crossroads-'+quality
        old_case,new_case=old_times[key],new_times[key]
        assert old_case['frames']==new_case['frames']==35 and old_case['parts']==new_case['parts']==1728
        timings[quality]={'before':old_case,'after':new_case}
        print(f"{role} {quality}: {old_case['medianMs']:.1f} -> {new_case['medianMs']:.1f} ms; p95 {old_case['p95Ms']:.1f} -> {new_case['p95Ms']:.1f} ms")
    summary[role]={'images':measurements,'timings':timings}
(candidate/'comparison.json').write_text(json.dumps(summary,indent=2))
