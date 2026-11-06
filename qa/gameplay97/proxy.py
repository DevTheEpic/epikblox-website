import http.server,urllib.request,urllib.error,os
from pathlib import Path
root=Path(__file__).resolve().parents[2]
cache=Path(__file__).resolve().parent/'asset-cache';cache.mkdir(exist_ok=True)
class H(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  path=self.path.split('?')[0]
  if path=='/qa91':
   self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(b'<!doctype html><html><head><style>body{margin:0}</style></head><body></body></html>');return
  # Everything else is fetched from the existing deployment with a normal browser UA.
  # Overrides are injected inside the isolated browser, never uploaded here.
  local=cache/path.lstrip('/')
  try:
   if local.is_file():data=local.read_bytes();mime=(local.with_name(local.name+'.mime')).read_text();status=200
   else:
    req=urllib.request.Request('https://epikblox-website.justusguy421.workers.dev'+self.path,headers={'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'})
    with urllib.request.urlopen(req,timeout=30) as r:data=r.read();mime=r.headers.get('Content-Type','application/octet-stream');status=r.status
    if not path.startswith('/api/') and status==200:
     local.parent.mkdir(parents=True,exist_ok=True);local.write_bytes(data);local.with_name(local.name+'.mime').write_text(mime)
   self.send_response(status);self.send_header('Content-Type',mime);self.end_headers();self.wfile.write(data)
  except Exception as e:self.send_response(502);self.end_headers();self.wfile.write(str(e).encode())
 def log_message(self,*args):pass
http.server.ThreadingHTTPServer(('127.0.0.1',8091),H).serve_forever()
