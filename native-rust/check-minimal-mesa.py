"""Private Windows CI fixture. Deploy just the WGL loader and its Mesa import closure."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

def sha(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()

def manifest(src, dest, evidence):
    available = {p.name.lower(): p for p in src.glob("*.dll")}
    if not {"opengl32.dll", "libgallium_wgl.dll"} <= available.keys():
        raise RuntimeError("Pinned Mesa WGL loader/driver is missing")
    parents = {"opengl32.dll": "WGL loader", "libgallium_wgl.dll": "WGL provider"}
    if "libglapi.dll" in available:
        parents["libglapi.dll"] = "WGL runtime"
    pending = list(parents)
    deployed = {}
    os_dll = re.compile(r"^(?:d3d(?:9|10(?:_1)?|11|12|12core)|dxgi|dxcompiler|dxil|d3dcompiler_\d+|vulkan-1|libegl|libglesv\d(?:_cm)?)\.dll$", re.I)
    while pending:
        name = pending.pop()
        if name in deployed or os_dll.fullmatch(name):
            continue
        dll = available[name]
        target = dest / dll.name
        # CEF and the system provide their own matched libraries. Do not overwrite them.
        packaged = target.exists()
        if not packaged:
            shutil.copyfile(dll, target)
        deployed[name] = {"sha256": sha(target), "requested_by": parents[name],
                          "source": "existing_package" if packaged else "mesa"}
        listing = subprocess.check_output(["dumpbin", "/nologo", "/dependents", str(dll)], text=True, errors="replace")
        for dep in re.findall(r"^\s*([A-Za-z0-9_+.-]+\.dll)\s*$", listing, re.M | re.I):
            dep = dep.lower()
            if dep in available and dep not in parents and not os_dll.fullmatch(dep):
                parents[dep] = name
                pending.append(dep)
    evidence.write_text(json.dumps({"copied": deployed, "mesa_distribution_dlls": sorted(available)}, indent=2))
    print("Minimal test-only WGL deployment:", ", ".join(sorted(deployed)))

if __name__ == "__main__":
    manifest(*(Path(p).resolve() for p in sys.argv[1:]))
