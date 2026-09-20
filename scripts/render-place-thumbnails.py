"""Render SVG thumbnails from the imported geometry, with game title artwork."""
from pathlib import Path
import json,math,html
root=Path(__file__).resolve().parents[1]
out=root/'epikblox-blank/public/assets/places'
for slug,file,title,year in [('crossroads','map.json','CROSSROADS','CLASSIC BRICK BATTLE'),('doomspire','maps/doomspire.json','DOOMSPIRE & TOWERS','2006 · BATTLE & BUILD'),('moon-falling','maps/moon-falling.json','THE MOON IS FALLING!','2007 · OH NOES!'),('fencing', 'maps/fencing.json', 'FENCING', '2008 · Stickmasterluke'),('midnight-sword-fight', 'maps/midnight-sword-fight.json', 'MIDNIGHT SWORD FIGHT', '2008 · BADGRAPHIX'),('speeding-wall', 'maps/speeding-wall.json', 'BE CRUSHED BY A SPEEDING WALL!', '2008 · NintendoZACHERY')]:
 m=json.loads((root/'multiplayer-server'/file).read_text());polys=[];angle=.65;ca=math.cos(angle);sa=math.sin(angle)
 def project(p):
  x,y,z=p;return ((x-z)*.707,(x+z)*.707*sa-y*ca,(x+z)*.707*ca+y*sa)
 def rotate(v,q):
  x,y,z,w=q;vx,vy,vz=v;tx=2*(y*vz-z*vy);ty=2*(z*vx-x*vz);tz=2*(x*vy-y*vx)
  return [vx+w*tx+y*tz-z*ty,vy+w*ty+z*tx-x*tz,vz+w*tz+x*ty-y*tx]
 for part in m['parts']:
  if part.get('alpha',1)<.1:continue
  p=part['p'][:];size=part['s'];color=part['color'];q=part['q']
  if part.get('behavior')=='moon':p[1]=330 # Preview 60 seconds into the actual falling cycle.
  if part['shape']==0:
   x,y,d=project(p);polys.append((d,('circle',x,y,max(size)/2,color)));continue
  pts=[]
  for a,b,c in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]:
   v=rotate([a*size[0]/2,b*size[1]/2,c*size[2]/2],q);pts.append(project([p[i]+v[i] for i in range(3)]))
  for indices,light in [([0,1,2,3],.73),([1,5,6,2],.82),([5,4,7,6],.65),([4,0,3,7],.72),([3,2,6,7],1.12)]:
   face=[pts[i] for i in indices];rgb=[min(255,int(int(color[i:i+2],16)*light)) for i in [1,3,5]];col='#'+''.join(f'{c:02x}' for c in rgb)
   polys.append((-100000 if size[0]*size[2]>50000 and size[1]<5 else sum(v[2] for v in face)/4,('poly',[(v[0],v[1]) for v in face],col)))
 # Consistent crop around the actual maps; reserve the bottom for readable artwork.
 raw=[]
 for _,p in polys:
  if p[0]=='poly':raw+=p[1]
  else:raw.extend([(p[1]-p[3],p[2]-p[3]),(p[1]+p[3],p[2]+p[3])])
 xmin,xmax=min(x for x,y in raw),max(x for x,y in raw);ymin,ymax=min(y for x,y in raw),max(y for x,y in raw)
 scale=min(610/(xmax-xmin),270/(ymax-ymin));ox=320-(xmin+xmax)/2*scale;oy=145-(ymin+ymax)/2*scale
 shape=[]
 for _,p in sorted(polys,key=lambda v:v[0]):
  if p[0]=='poly':shape.append('<polygon points="'+' '.join(f'{x*scale+ox:.1f},{y*scale+oy:.1f}' for x,y in p[1])+'" fill="'+p[2]+'"/>')
  else:shape.append(f'<circle cx="{p[1]*scale+ox:.1f}" cy="{p[2]*scale+oy:.1f}" r="{p[3]*scale:.1f}" fill="{p[4]}"/>')
 svg=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" role="img" aria-label="{html.escape(m['name'])}"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#487eb5"/><stop offset="1" stop-color="#bfe7fa"/></linearGradient></defs><rect width="640" height="400" fill="url(#sky)"/>{''.join(shape)}<path d="M0 306 L640 280 V400 H0Z" fill="#132b45"/><text x="320" y="340" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="{min(37,940//len(title))}" fill="#ffdb48" stroke="#000" stroke-width="1" paint-order="stroke">{html.escape(title)}</text><text x="320" y="374" text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold" font-size="17" letter-spacing="3" fill="#fff">{html.escape(year)}</text></svg>'''
 (out/f'{slug}.svg').write_text(svg)
print('Rendered game thumbnails from map geometry.')
