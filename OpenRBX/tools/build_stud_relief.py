"""Build the classic surface-normal atlases and Direct3D 9 assembly from the Epikblox originals."""
from pathlib import Path
import argparse, subprocess, tempfile
from PIL import Image
def build(atlas, output, compiler):
    output.mkdir(parents=True,exist_ok=True)
    source=Image.open(atlas).convert("RGB")
    if source.size!=(128,2560):
        raise ValueError("Expected the Epikblox 128 by 2560 color and normal atlas")
    for filename,height,band,repeat in [("SurfacesNormals.png",512,128,1),("StudStripNormals.png",256,85,32)]:
        tile=Image.new("RGB",(64,height),(128,128,255))
        for i in range(2):
            normal=source.crop((0,1280+i*256,128,1536+i*256)).resize((64,band),Image.Resampling.LANCZOS)
            tile.paste(normal,(0,i*band))
        target=Image.new("RGB",(64*repeat,height))
        for column in range(repeat):
            target.paste(tile,(column*64,0))
        target.save(output/filename)
    with tempfile.TemporaryDirectory() as tmp:
        for entry,profile in [("vertexMain","vs_3_0"),("pixelMain","ps_3_0")]:
            asm=Path(tmp)/"program.txt"
            subprocess.run([str(compiler),"/nologo","/T",profile,"/E",entry,"/O3","/Fc",str(asm),
                            "/Fo",str(Path(tmp)/"program.bin"),str(Path(__file__).with_name("stud_relief.hlsl"))],check=True)
            lines=[line for line in asm.read_text().splitlines() if line.strip() and not line.lstrip().startswith("//")]
            (output/(profile+".asm")).write_text("\n".join(lines)+"\n",encoding="ascii")
if __name__=="__main__":
    p=argparse.ArgumentParser()
    for option in ["atlas","output","compiler"]:p.add_argument("--"+option,type=Path,required=True)
    build(**vars(p.parse_args()))
