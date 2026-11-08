#!/usr/bin/env bash
# Run in a real X11 session or under xvfb-run. Pass the project's built static libraylib.a.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
native=$(cd "$here/../.." && pwd)
raylib=${1:?Pass the path to the built libraylib.a}
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
args=(-std=c11 -O2 -Wall -Wextra -I"$native/c" -I"$native/vendor/raylib")
libs=("$raylib" -lGL -lX11 -lm -ldl -lpthread)
cc "${args[@]}" -DrlGetProcAddress=test_pair_proc -c "$native/c/paired_gl.c" -o "$work/probe.o"
cc "${args[@]}" "$here/readback.c" "$work/probe.o" "${libs[@]}" -o "$work/readback"
cc "${args[@]}" -DINTERCEPT_ONLY -c "$here/readback.c" -o "$work/intercept.o"
cc "${args[@]}" "$here/state.c" "$work/intercept.o" "$work/probe.o" "${libs[@]}" -o "$work/state"
"$work/readback"
"$work/state"
