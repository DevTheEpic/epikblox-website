import http.server,urllib.request,urllib.error,mimetypes,os
from pathlib import Path
from urllib.parse import unquote
root=Path(__file__).resolve().parents[2]
cache=Path(os.environ.get('EPIK_QA_CACHE','/tmp/epik-humanoid104-cache'));cache.mkdir(exist_ok=True)
overrides=set()
class H(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  path=unquote(self.path.split('?')[0]);live='live=1' in self.path
  try:
   if path=='/qa101':data=b'<!doctype html><html><head><style>body{margin:0}</style></head><body></body></html>';mime='text/html';status=200
   elif path in overrides and not live and os.environ.get('EPIK101_PUBLISHED')!='1':data=(root/'dist'/path.lstrip('/')).read_bytes();mime=mimetypes.guess_type(path)[0] or 'application/octet-stream';status=200
   else:
    local=cache/path.lstrip('/')
    if local.is_file() and not live:data=local.read_bytes();mime=local.with_name(local.name+'.mime').read_text();status=200
    else:
     req=urllib.request.Request('https://epikblox-website.justusguy421.workers.dev'+self.path,headers={'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'})
     try:
      with urllib.request.urlopen(req,timeout=45) as r:data=r.read();mime=r.headers.get('Content-Type','application/octet-stream');status=r.status
     except urllib.error.HTTPError as e:data=e.read();mime=e.headers.get('Content-Type','text/plain');status=e.code
     if not path.startswith('/api/') and status==200:local.parent.mkdir(parents=True,exist_ok=True);local.write_bytes(data);local.with_name(local.name+'.mime').write_text(mime)
   self.send_response(status);self.send_header('Content-Type',mime);self.end_headers();self.wfile.write(data)
  except Exception as e:self.send_response(502);self.end_headers();self.wfile.write(str(e).encode())
 def log_message(self,*args):pass
http.server.ThreadingHTTPServer(('127.0.0.1',8091),H).serve_forever()
