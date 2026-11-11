"""Build the Windows profile and places helper with Python, Pillow, Tk and PyInstaller."""
import argparse
from pathlib import Path
import ssl
import PyInstaller.__main__
import websocket  # Required by the frozen multiplayer transport.

parser=argparse.ArgumentParser()
parser.add_argument("--output",type=Path,required=True)
parser.add_argument("--work",type=Path,required=True)
args=parser.parse_args()
args.work.mkdir(parents=True,exist_ok=True)
options=["--noconfirm","--onefile","--name","EpikbloxAvatar","--exclude-module","numpy","--exclude-module","matplotlib",
         "--workpath",str(args.work/"work"),"--distpath",str(args.output),"--specpath",str(args.work)]
source=Path(__file__).resolve().parents[1]
options += ["--icon",str(source/"Client/win/res/icon_128.ico"),"--add-data",str(source/"assets/branding/App_LOGO.png")+";."]
options += ["--add-data",str(source.parent/"src/classic-bundled-media.json")+";."]
# Some managed Python builds ship additional OS trust policy beside ssl.py.
# The frozen application uses the same policy and validates HTTPS normally.
trust=Path(ssl.__file__).with_name("codex-rejected-cas.pem")
if trust.is_file():options+=["--add-data",str(trust)+";."]
# The terrain runtime uses the exact player generator and both supported place compression codecs.
options+=["--collect-binaries","wasmtime","--collect-data","wasmtime","--collect-submodules","zstandard"]
PyInstaller.__main__.run(options+[str(Path(__file__).with_name("classic_profile.py"))])
