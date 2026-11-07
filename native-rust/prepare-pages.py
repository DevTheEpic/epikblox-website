from html.parser import HTMLParser
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1])

class Document(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = self.skip = 0
        self.parts = []
    def handle_starttag(self, tag, attributes):
        if tag == 'main': self.depth += 1
        if not self.depth: return
        if tag in ('script', 'style', 'nav'): self.skip += 1
        if not self.skip and tag in ('p', 'h1', 'h2', 'h3', 'li', 'section', 'br'):
            self.parts.append('\n\n')
    def handle_endtag(self, tag):
        if self.depth and tag in ('script', 'style', 'nav'): self.skip = max(0, self.skip-1)
        if tag == 'main': self.depth = max(0, self.depth-1)
    def handle_data(self, value):
        if self.depth and not self.skip: self.parts.append(value)

pages = {'terms':'terms','privacy':'privacy','news':'BrickNews','parents':'parents','downloads':'download'}
pages.update({'parents-'+name:'parents/'+name for name in ('guide','safety','faqs','membership','learning','community')})
for name, source in pages.items():
    parser = Document()
    parser.feed((root / 'epikblox-blank/public' / source / 'index.html').read_text(encoding='utf8'))
    paragraphs = [re.sub(r'\s+', ' ', p).strip() for p in ''.join(parser.parts).split('\n\n') if p.strip()]
    if not paragraphs: raise RuntimeError('Missing legal page: ' + name)
    (out / (name + '.txt')).write_text('\n\n'.join(paragraphs), encoding='utf8')
