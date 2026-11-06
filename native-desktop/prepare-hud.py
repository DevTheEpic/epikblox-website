"""Rasterize the project's existing interface font for the native OpenGL HUD."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import json,sys
root=Path(__file__).resolve().parent.parent
out=Path(sys.argv[1]);font=ImageFont.truetype(str(root/'native-desktop/assets/source/fonts/Regular.ttf'),22)
im=Image.new('RGBA',(512,448),(255,255,255,0));d=ImageDraw.Draw(im);widths={}
for c in range(32,256):
 x=(c-32)%16*32;y=(c-32)//16*32
 d.text((x+1,y),chr(c),font=font,fill='white');widths[str(c)]=font.getlength(chr(c))
im.save(out/'hud-font.png');(out/'hud-font.json').write_text(json.dumps(widths))
