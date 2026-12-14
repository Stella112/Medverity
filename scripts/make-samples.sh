#!/bin/sh
# Renders the synthetic sample images with a headless browser. Run from the repo root.
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
root=$(pwd -W)
shot() { "$EDGE" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --window-size="$2" --screenshot="$root/public/samples/$1.png" "file:///$root/scripts/samples/$1.html" 2>/dev/null; }
shot lab-book 1100,780
shot pack 900,640
shot temp-chart 1100,760
