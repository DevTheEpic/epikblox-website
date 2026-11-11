"""Build the Player host against the original Player's CEF SDK (x64 VS developer prompt)."""
import argparse, subprocess
from pathlib import Path
p=argparse.ArgumentParser()
for key in ["repo","cef","wrapper","output"]:p.add_argument("--"+key,required=True,type=Path)
a=p.parse_args()
source=Path(__file__).resolve().parents[1]
a.output.mkdir(parents=True,exist_ok=True)
rc=a.output/"player.rc"
rc.write_text('128 ICON "'+str(source/"Client/win/res/icon_128.ico").replace("\\","/")+'"\n',encoding="ascii")
subprocess.run(["rc","/nologo","/fo",str(a.output/"player.res"),str(rc)],cwd=a.output,check=True)
subprocess.run(["cl","/nologo","/O2","/MD","/std:c++20","/EHsc","/Zc:__cplusplus","/D_CRT_SECURE_NO_WARNINGS","/DUNICODE","/D_UNICODE","/DNOMINMAX","/DWIN32_LEAN_AND_MEAN","/I"+str(a.cef),"/I"+str(a.repo/"native-desktop/vendor"),str(source/"tools/player_shell.cpp"),str(source.parent/"native-rust/c/site.cpp"),str(source.parent/"native-rust/c/discord_presence.c"),str(a.output/"player.res"),"/link","/SUBSYSTEM:WINDOWS","/OUT:"+str(a.output/"EPIKBLOX Browser.exe"),str(a.wrapper),str(a.cef/"Release/libcef.lib"),"advapi32.lib","shell32.lib","ole32.lib","uuid.lib","propsys.lib","crypt32.lib","comdlg32.lib","shlwapi.lib","user32.lib","gdi32.lib","version.lib","winmm.lib","delayimp.lib"],cwd=a.output,check=True)
