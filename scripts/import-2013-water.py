"""Convert the archived December 11, 2013 water frames; no painted detail."""
import concurrent.futures, hashlib, json, math, urllib.request
from pathlib import Path
from PIL import Image
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "epikblox-blank/public/textures/2013"
CACHE = Path("/tmp/epikblox-water-2013")
BASE = "https://archive.roblonium.com/Client/Windows/RobloxPlayer/main%20%28roblox.com%29/2013/12.2013/December%2011%20%280.132.0.41338%29/"
CACHE.mkdir(exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
def frame(i):
    name = f"RealWave_{i:04d}.dds"
    path = CACHE / name
    url = BASE + "content/textures/water/a/" + name
    if not path.exists(): path.write_bytes(urllib.request.urlopen(url, timeout=30).read())
    raw = Image.open(path).convert("RGBA")
    normal = Image.new("RGB", raw.size)
    # water.hlsl pixelNormal: X=alpha, Y=green, Z=sqrt(1.001-dot(XY,XY)).
    normal.putdata([(round(a), round(g), round((math.sqrt(max(.001, 1.001-(a/127.5-1)**2-(g/127.5-1)**2))*.5+.5)*255)) for r,g,b,a in raw.getdata()])
    normal = normal.resize((128,128),Image.Resampling.BOX)
    return normal,{"file":name,"url":url,"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
    frames = list(executor.map(frame, range(1,26)))
atlas = Image.new("RGB",(650,650))
for i,(image,source) in enumerate(frames):
    x,y=(i%5)*130,(i//5)*130
    atlas.paste(image,(x+1,y+1))
    atlas.paste(image.crop((127,0,128,128)),(x,y+1));atlas.paste(image.crop((0,0,1,128)),(x+129,y+1))
    atlas.paste(image.crop((0,127,128,128)),(x+1,y));atlas.paste(image.crop((0,0,128,1)),(x+1,y+129))
    for dx,dy,sx,sy in [(0,0,127,127),(129,0,0,127),(0,129,127,0),(129,129,0,0)]: atlas.putpixel((x+dx,y+dy),image.getpixel((sx,sy)))
atlas.save(OUT/"water-normal-atlas.png",optimize=True)
# A neutral lighting preview of frame 1 for static, server-rendered avatars.
preview=Image.new("RGB",(128,128))
preview.putdata([(max(0,min(255,round(210+(r-128)*.12+(g-128)*.18))),)*3 for r,g,b in frames[0][0].getdata()])
preview.save(OUT/"water-diffuse.png",optimize=True)
manifest={"client":"Roblox Player 0.132.0.41338, December 11, 2013","sourceDirectory":BASE+"content/textures/water/a/","shader":BASE+"shaders/water.hlsl","conversion":"All 25 original 256x256 DXT5 DDS frames decoded using the original alpha/green normal packing. Browser atlas resized to 128px per frame, 5x5 with periodic 1px gutters; linear interpolation, no painted detail. Static avatar preview is neutral lighting from frame 1. Animation playback is EpikBlox's 12fps adaptation.","frames":[s for _,s in frames]}
(OUT/"water-sources.json").write_text(json.dumps(manifest,indent=2)+"\n")
print("water atlas bytes:",(OUT/"water-normal-atlas.png").stat().st_size)
