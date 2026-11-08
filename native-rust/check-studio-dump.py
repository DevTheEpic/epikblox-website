"""Print the faulting image and x64 stack pointer from a WER minidump."""
from pathlib import Path
from struct import unpack_from
import sys

data = Path(sys.argv[1]).read_bytes()
assert data[:4] == b"MDMP"
number, directory = unpack_from("<II", data, 8)
streams = {kind: (size, rva) for kind, size, rva in
           (unpack_from("<III", data, directory + i*12) for i in range(number))}
exception = streams[6][1]
thread, = unpack_from("<I", data, exception)
code, = unpack_from("<I", data, exception + 8)
address, = unpack_from("<Q", data, exception + 24)
module_stream = streams[4][1]
count, = unpack_from("<I", data, module_stream)
modules = []
for i in range(count):
    base, length, _, _, name = unpack_from("<QIIII", data, module_stream + 4 + i*108)
    chars, = unpack_from("<I", data, name)
    filename = data[name+4:name+4+chars].decode("utf-16-le").split("\\")[-1]
    modules.append((base, base+length, filename))

def image(value):
    return next((f"{name}+0x{value-base:x}" for base, end, name in modules if base <= value < end), "(unknown image)")

print(f"Exception {code:#x} on thread {thread}, instruction {address:#x} in {image(address)}")
if code == 0xc0000005:
    access, target = unpack_from("<QQ", data, exception+40)
    print(f"Access type {access}, target {target:#x}")
# CDB is preferred for proper unwinding. These addresses aid triage when absent.
context_rva, = unpack_from("<I", data, exception+164)
rsp, = unpack_from("<Q", data, context_rva+152)
threads = streams[3][1]
for index in range(unpack_from("<I", data, threads)[0]):
    entry = threads+4+index*48
    if unpack_from("<I", data, entry)[0] != thread:
        continue
    start, size, offset = unpack_from("<QII", data, entry+24)
    if not start <= rsp < start+size:
        break
    results = []
    for i in range(offset+rsp-start, min(offset+size, offset+rsp-start+512),8):
        if i+8 > offset+size: break
        addr, = unpack_from("<Q", data, i)
        label = image(addr)
        if label != "(unknown image)" and label not in results:
            results.append(label)
    print("Module addresses on stack (unwinding unavailable):", ", ".join(results))
    break
