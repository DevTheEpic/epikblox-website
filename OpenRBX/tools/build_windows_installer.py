import argparse
from pathlib import Path
import ssl
from PIL import Image
import PyInstaller.__main__


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    args = parser.parse_args()
    tools = Path(__file__).resolve().parent
    assets = tools.parent / "assets"
    args.work.mkdir(parents=True, exist_ok=True)
    icon = args.work / "einstall.ico"
    with Image.open(assets / "branding/App_LOGO.png") as original:
        mark = original.convert("RGBA")
        mark.thumbnail((256, 256), Image.Resampling.LANCZOS)
        square = Image.new("RGBA", (256, 256))
        square.alpha_composite(mark, ((256 - mark.width)//2, (256 - mark.height)//2))
        square.save(icon, sizes=[(n,n) for n in (16,24,32,48,64,128,256)])
    options = ["--name","einstall","--onefile","--windowed","--noconfirm","--noupx",
               "--distpath",str(args.output),"--workpath",str(args.work/"work"),
               "--specpath",str(args.work),"--icon",str(icon),
               "--exclude-module","numpy","--exclude-module","matplotlib"]
    for relative in ("branding/App_LOGO.png","installer/wordmark.png","installer/character.png"):
        source = assets / relative
        options.extend(["--add-data",str(source)+";"+Path(relative).parent.as_posix()])
    trust = Path(ssl.__file__).with_name("codex-rejected-cas.pem")
    if trust.is_file():
        options.extend(["--add-data",str(trust)+";."])
    PyInstaller.__main__.run(options+[str(tools/"windows_installer.py")])


if __name__=="__main__":
    main()
