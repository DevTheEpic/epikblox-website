"""Texture layout shared by Studio's exported file meshes and public outfits."""
from PIL import Image, ImageColor, ImageOps

NAMES = ("Head", "Torso", "Right Arm", "Left Arm", "Right Leg", "Left Leg")
DEFAULTS = ("#f5cd30", "#0d69ac", "#f5cd30", "#f5cd30", "#4b974b", "#4b974b")
TILE = 128
# Epikblox Player's 585 by 559 shirt and pants template, in front/back/left/right/top/bottom order.
TORSO = [(231,74,128,128),(427,74,128,128),(165,74,64,128),(361,74,64,128),(231,8,128,64),(231,204,128,64)]
RIGHT = [(217,355,64,128),(85,355,64,128),(151,355,64,128),(19,355,64,128),(217,289,64,64),(217,485,64,64)]
LEFT = [(308,355,64,128),(440,355,64,128),(506,355,64,128),(374,355,64,128),(308,289,64,64),(308,485,64,64)]

def face_index(normals):
    x, y, z = (sum(n[k] for n in normals) for k in range(3))
    if abs(z) >= max(abs(x), abs(y)):
        return 0 if z >= 0 else 1
    if abs(x) >= abs(y):
        return 2 if x < 0 else 3
    return 4 if y > 0 else 5

def mesh_uv(face, unit):
    x, y, z = unit
    u,v = ((x,y),(1-x,y),(z,y),(1-z,y),(x,1-z),(x,z))[face]
    # Direct3D file meshes invert V on import. Inset each tile by half a texel.
    u = (0.5 + min(1,max(0,u))*(TILE-1))/TILE
    v = (0.5 + min(1,max(0,v))*(TILE-1))/TILE
    return ((face%3 + u)/3, 1 - (face//3 + 1-v)/2)

def template_tile(image, rectangle):
    x,y,w,h = rectangle
    sx,sy = image.width/585, image.height/559
    return image.crop((round((x+1)*sx),round((y+1)*sy),round((x+w-1)*sx),round((y+h-1)*sy))).resize((TILE,TILE),Image.Resampling.LANCZOS)

def print_image(tile, image, area, fit=False, height_scale=1):
    x,y,w,h = (round(k*TILE) for k in area)
    if fit:
        bounds=image.getchannel("A").point(lambda alpha: 255 if alpha>70 else 0).getbbox()
        if not bounds: return
        stamp=ImageOps.contain(image.crop(bounds),(w,h),Image.Resampling.LANCZOS)
        if height_scale != 1:
            stamp=stamp.resize((stamp.width,min(h,round(stamp.height*height_scale))),Image.Resampling.LANCZOS)
        x+=(w-stamp.width)//2
        y+=(h-stamp.height)//2
    else:
        stamp=image.resize((w,h),Image.Resampling.LANCZOS)
    tile.alpha_composite(stamp,(x,y))

def skin(part, color, face, logo, shirt=None, pants=None, tshirt=None, gloss=None):
    atlas=Image.new("RGB",(3*TILE,2*TILE))
    rects=TORSO if part=="Torso" else (RIGHT if part.startswith("Right") else LEFT)
    for side in range(6):
        tile=Image.new("RGBA",(TILE,TILE))
        if pants and (part=="Torso" or part.endswith("Leg")):
            tile.alpha_composite(template_tile(pants,rects[side]))
        if shirt and (part=="Torso" or part.endswith("Arm")):
            tile.alpha_composite(template_tile(shirt,rects[side]))
        if side==0:
            if part=="Head": print_image(tile,face,(.275,.05,.45,.9))
            elif part=="Torso":
                if tshirt: print_image(tile,tshirt,(0,0,1,1))
                elif not shirt:
                    # The supplied beta suffix sits below the far-right stroke of the X.
                    wordmark=logo.copy()
                    wordmark.paste((0,0,0,0),(round(.869*logo.width),round(.575*logo.height),logo.width,logo.height))
                    print_image(tile,wordmark,(.055,.15,.41,.22),True,height_scale=1.25)
        origin=((side%3)*TILE,(side//3)*TILE)
        if gloss is not None:
            # Alpha masks specular light wherever face ink, a print or clothing covers the plastic.
            mask=Image.new("RGBA",tile.size,"white")
            mask.putalpha(ImageOps.invert(tile.getchannel("A")))
            gloss.paste(mask,origin)
        base=Image.new("RGBA",tile.size,ImageColor.getrgb(color)+(255,))
        base.alpha_composite(tile)
        atlas.paste(base.convert("RGB"),origin)
    return atlas
