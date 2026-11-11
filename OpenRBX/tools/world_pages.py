import gzip
import json
import tempfile

PAGE_TYPE="application/vnd.epikblox.place-pages"
UPLOAD_TYPE=PAGE_TYPE+"+gzip"
MAX_RAW=512*1024**2
MAX_LINE=5*1024**2


def large(world):
    return isinstance(world,dict) and (len(world.get("parts",[]))>=1000 or len((world.get("classicPlace") or {}).get("objects",[]))>=2000)


def json_upload(body):
    encoded=bytearray()
    encoder=json.JSONEncoder(ensure_ascii=False,separators=(",",":"),allow_nan=False)
    for part in encoder.iterencode(body):
        chunk=part.encode("utf-8")
        if len(encoded)+len(chunk)>5500000:
            return None
        encoded.extend(chunk)
    return bytes(encoded)


def request_stream(body):
    def encoded(value):
        return json.dumps(value,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode("utf-8")
    target=tempfile.SpooledTemporaryFile(max_size=4*1024**2,mode="w+b")
    raw_size=0
    try:
        with gzip.GzipFile(fileobj=target,mode="wb",compresslevel=3,mtime=0) as archive:
            def send(line):
                nonlocal raw_size
                if len(line)>MAX_LINE:raise ValueError("A single place page exceeds 5 MiB.")
                raw_size+=len(line)+1
                if raw_size>MAX_RAW:raise ValueError("Expanded place exceeds 512 MiB.")
                archive.write(line+b"\n")
            send(encoded(["request",{k:v for k,v in body.items() if k!="world"}]))
            world=body["world"]
            header={k:v for k,v in world.items() if k not in ("parts","models","classicPlace","classicPartRefs")}
            graph=world.get("classicPlace",{})
            if graph:header["classicPlace"]={"version":graph["version"],"images":graph["images"]}
            send(encoded(["meta",header]))
            for key,records in (("parts",world.get("parts")),("models",world.get("models")),("refs",world.get("classicPartRefs")),("objects",graph.get("objects"))):
                group=[];length=0
                prefix=b'["'+key.encode()+b'",['
                for record in records or ():
                    data=encoded(record)
                    if group and (len(group)>=384 or length+len(data)>384*1024):
                        send(prefix+b",".join(group)+b"]]");group=[];length=0
                    group.append(data);length+=len(data)+1
                if group:send(prefix+b",".join(group)+b"]]")
        size=target.tell()
        if size>48*1024**2:raise ValueError("Compressed place upload exceeds 48 MiB.")
        target.seek(0)
        return target,size
    except BaseException:
        target.close()
        raise


def read_response(response):
    if response.headers.get_content_type()!=PAGE_TYPE:
        raw=response.read(32*1024**2+1)
        if len(raw)>32*1024**2:raise ValueError("The service returned more than 32 MiB without paging.")
        return json.loads(raw or b"{}")
    header=world=None
    total=0
    while True:
        line=response.readline(MAX_LINE+2)
        if not line:break
        total+=len(line)
        if len(line)>MAX_LINE+1 or total>MAX_RAW:raise ValueError("The service returned an oversized place page.")
        key,value=json.loads(line)
        if header is None:
            if key!="response" or not isinstance(value,dict):raise ValueError("Invalid place response header.")
            header=value;continue
        if key=="meta":
            if world is not None:raise ValueError("Duplicate place page header.")
            world=dict(value,parts=[])
            if "classicPlace" in world:
                world["classicPlace"]["objects"]=[];world["classicPartRefs"]=[]
            continue
        if world is None or not isinstance(value,list) or len(value)>1024:raise ValueError("Invalid place response page.")
        if key=="objects":items=world["classicPlace"]["objects"]
        elif key=="refs":items=world["classicPartRefs"]
        elif key in ("parts","models"):items=world.setdefault(key,[])
        else:raise ValueError("Unsupported place page.")
        items.extend(value)
        if len(items)>(400000 if key=="objects" else 100000):raise ValueError("The server returned too many place records.")
    if world is None or header is None:raise ValueError("Incomplete place response.")
    if header["field"]=="map":
        payload=header["payload"]
        output={**world,"version":3,"name":payload["name"],"gameId":payload["gameId"],"spawns":[world["spawn"]],"tools":world.get("starterTools",[1,2,3,4])}
        for part in output["parts"]:
            part.setdefault("anchored",True);part.setdefault("solid",True);part.setdefault("alpha",1)
            studs=part.get("surface")=="studs";part["surfaces"]=[0,0,3 if studs else 0,4 if studs else 0,0,0]
        if world.get("terrain"):output["terrainSpec"]=world["terrain"]
        return output
    if header["field"]!="world":raise ValueError("Invalid place response type.")
    return {**header["payload"],"world":world}
