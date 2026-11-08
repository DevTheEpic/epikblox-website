#!/bin/sh
# Xft.dpi exercises GLFW's native content scale. A design-zoom override alone
# cannot reproduce a duplicated window-to-framebuffer DPI conversion.
set -eu
binary=$(realpath "${1:?pass the studio_dpi example executable}")
output=$(mkdir -p "${2:?pass an output directory}" && realpath "$2")
for dpi in 96 120 144; do
    case $dpi in
        96) scale=1 ;;
        120) scale=1.25 ;;
        144) scale=1.5 ;;
    esac
    xvfb-run -a -s '-screen 0 1920x1080x24 -noreset' sh -eu -c '
        printf "Xft.dpi: %s\n" "$1" | xrdb -merge
        jwm >"$3/wm-$1.log" 2>&1 & wm=$!
        trap '\''kill "$wm" 2>/dev/null || true'\'' EXIT
        tries=0
        until xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"; do
            tries=$((tries+1))
            [ "$tries" -lt 100 ] || { echo "Window manager did not start"; exit 1; }
            sleep .05
        done
        EPIK_NO_AUDIO=1 LIBGL_ALWAYS_SOFTWARE=1 "$4" "$3/$1" "$2"
    ' sh "$dpi" "$scale" "$output" "$binary"
done
