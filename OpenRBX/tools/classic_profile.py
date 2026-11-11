"""Prepare a public Epikblox outfit for the classic Windows player."""
import argparse
import concurrent.futures
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import time
from urllib.parse import quote, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from xml.etree import ElementTree as ET
from PIL import Image, ImageOps

from classic_accessories import attachment
from classic_skin import NAMES, DEFAULTS, TILE, skin

ORIGIN="https://epikblox-website.justusguy421.workers.dev"
BUILTINS={"2026-epikblox-visor","cheez-hat","cone","teapot-hat"}
USERNAME=re.compile(r"[A-Za-z0-9_-]{1,32}\Z")
ASSET=re.compile(r"[A-Za-z0-9_-]{1,80}\Z")
FORMAT=b"epikblox-classic-outfit-v6"

class SameOrigin(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl)[:2]!=urlsplit(ORIGIN)[:2]: raise ValueError("Unexpected asset redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def fetch(path,limit=8*1024*1024):
    req=Request(ORIGIN+path,headers={"User-Agent":"Epikblox-ClassicStudio/1","Accept":"*/*"})
    with build_opener(SameOrigin()).open(req,timeout=12) as response:
        data=response.read(limit+1)
    if len(data)>limit: raise ValueError("Outfit asset is too large")
    return data

def picture(data):
    image=Image.open(io.BytesIO(data))
    if max(image.size)>4096: raise ValueError("Outfit image is too large")
    return image.convert("RGBA")

def publish_pointer(home,rev):
    with tempfile.NamedTemporaryFile("w",dir=home,delete=False,encoding="ascii") as tmp:
        tmp.write(rev)
    os.replace(tmp.name,home/"current.txt")

def prepare(user,assets,cache):
    if not USERNAME.fullmatch(user): raise ValueError("Invalid avatar username")
    home=cache/user.lower();home.mkdir(parents=True,exist_ok=True)
    pointer=home/"current.txt"
    if pointer.is_file() and time.time()-pointer.stat().st_mtime<30:
        old=pointer.read_text().strip()
        if re.fullmatch("[a-f0-9]{24}",old) and (home/old/"fit-v6").is_file() and (home/old/"character.rbxm").is_file(): return home/old
    data=json.loads(fetch("/api/avatar-profile?user="+quote(user),2*1024*1024))
    profile=data["profile"]
    if profile["username"].casefold()!=user.casefold(): raise ValueError("Avatar profile was not found")
    entries={i["_id"]:i for i in data.get("items",[]) if isinstance(i,dict) and "_id" in i}
    worn=[]
    for key in dict.fromkeys(profile.get("equippedItems",[])[:64]):
        if not isinstance(key,str) or not ASSET.fullmatch(key): continue
        if key in BUILTINS: worn.append({"_id":key,"name":key,"kind":"accessory","builtin":True,"attach":"head"})
        elif key in entries and entries[key].get("kind") in ("accessory","shirt","pants","tshirt"): worn.append(entries[key])
    def get_item(meta):
        key=meta["_id"]
        if meta.get("builtin"): return (assets/"accessories"/(key+".glb")).read_bytes()
        return fetch("/api/catalog/creations/"+quote(key)+("/model" if meta["kind"]=="accessory" else "/image"))
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        payloads=list(pool.map(get_item,worn))
    face=(assets/"textures/face.png").read_bytes()
    face_id=profile.get("face","Smile")
    if face_id not in ("Smile","Frown"):
        face=fetch("/api/faces/"+quote(face_id,safe="")+"/image")
    base=(assets/"fonts/character.rbxm").read_bytes();logo=(assets/"textures/EpikbloxLogo.png").read_bytes()
    digest=hashlib.sha256(FORMAT+base+logo+face+json.dumps([profile,worn],sort_keys=True).encode())
    for body in payloads:digest.update(hashlib.sha256(body).digest())
    rev=digest.hexdigest()[:24];final=home/rev
    if (final/"character.rbxm").is_file(): publish_pointer(home,rev);return final
    staging=Path(tempfile.mkdtemp(prefix="prepare-",dir=home))
    try:
        root=ET.fromstring(base);model=root.find("Item");layers={}
        face_image=picture(face)
        if face_id=="Frown": face_image=ImageOps.flip(face_image)
        prefix="rbxasset://epik-outfits/"+user.lower()+"/"+rev+"/"
        for n,(meta,raw) in enumerate(zip(worn,payloads)):
            if meta["kind"]=="accessory": attachment(model,meta,raw,staging,prefix,n)
            else: layers[meta["kind"]]=picture(raw)
        for part in model.findall("Item[@class='Part']"):
            name=part.findtext("Properties/string[@name='Name']")
            if name not in NAMES: continue
            color=profile.get("bodyColors",{}).get(name.replace(" ","").lower(),DEFAULTS[NAMES.index(name)])
            if not re.fullmatch(r"#[0-9A-Fa-f]{6}",str(color)):color=DEFAULTS[NAMES.index(name)]
            filename=name.replace(" ","")+".png"
            gloss=Image.new("RGBA",(3*TILE,2*TILE))
            skin(name,color,face_image,picture(logo),gloss=gloss,**layers).save(staging/filename)
            gloss.save(staging/(filename+".gloss.png"))
            part.find("Item[@class='SpecialMesh']/Properties/Content[@name='TextureId']/url").text=prefix+filename
        (staging/"fit-v6").touch()
        color=profile.get("nameColor","")
        if re.fullmatch(r"#[0-9a-fA-F]{6}",str(color)):
            (staging/"name-color.txt").write_text(str(int(color[1:],16)),encoding="ascii")
        ET.ElementTree(root).write(staging/"character.rbxm",encoding="utf-8",short_empty_elements=False)
        try: staging.rename(final)
        except OSError:
            if not (final/"character.rbxm").is_file(): raise
        publish_pointer(home,rev)
        return final
    finally:
        if staging.exists():shutil.rmtree(staging)

if __name__=="__main__":
    import sys
    if sys.argv[1:] in (["--account-status"],["--account-signin"]):
        from classic_cloud import account_pipe
        account_pipe(sys.argv[1]=="--account-status")
        raise SystemExit(0)
    if len(sys.argv)>=7 and sys.argv[1]=="--update-launch":
        from classic_update import agent
        agent(Path(sys.argv[2]),Path(sys.argv[3]),(sys.argv[4],sys.argv[5],sys.argv[7:]))
        raise SystemExit(0)
    if len(sys.argv)==4 and sys.argv[1]=="--update-agent":
        from classic_update import agent
        agent(Path(sys.argv[2]),Path(sys.argv[3]))
        raise SystemExit(0)
    if sys.argv[1:]==["--classic-join"]:
        from classic_match import main
        raise SystemExit(main())
    if len(sys.argv)==4 and sys.argv[1]=="--mount-media":
        from classic_media import mount
        mount(Path(sys.argv[2]),Path(sys.argv[3]))
        raise SystemExit(0)
    if len(sys.argv)==4 and sys.argv[1]=="--import-place":
        from classic_binary import convert_file, TerrainPlaceError
        try:
            convert_file(Path(sys.argv[2]),Path(sys.argv[3]))
        except TerrainPlaceError:
            raise SystemExit(86)
        except Exception as error:
            Path(sys.argv[3]+".error").write_text(str(error),encoding="utf-8")
            raise SystemExit(1)
        raise SystemExit(0)
    if len(sys.argv)==4 and sys.argv[1]=="--connection":
        from classic_connection import watch
        watch(sys.argv[2],sys.argv[3])
        raise SystemExit(0)
    if len(sys.argv)>1 and sys.argv[1]=="--places":
        from classic_cloud import main
        raise SystemExit(main(sys.argv[2:]))
    parser=argparse.ArgumentParser()
    parser.add_argument("--user",required=True)
    parser.add_argument("--assets",type=Path,required=True)
    parser.add_argument("--cache",type=Path,required=True)
    args=parser.parse_args()
    prepare(args.user,args.assets,args.cache)
