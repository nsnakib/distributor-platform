#!/bin/bash
# Joins version-c/chapters/*.webm (in name order) into version-c/product-tour-complete.mp4 (H.264).
# Uses an ffmpeg that has libx264 (default: the one in the Kilo Code VS Code extension; override with FFMPEG=...).
set -e
cd "$(dirname "$0")/version-c"
FF=${FFMPEG:-/home/bjit/.vscode/extensions/kilocode.kilo-code-7.10.0-linux-x64/bin/ffmpeg}
ls "$PWD"/chapters/*.webm | sort | sed "s#^#file '#; s#\$#'#" > concat-list.txt
$FF -y -loglevel error -f concat -safe 0 -i concat-list.txt -vf "scale=1440:810,fps=25" -c:v libx264 -crf 24 -preset veryfast -pix_fmt yuv420p -movflags +faststart -an product-tour-complete.mp4
echo "wrote product-tour-complete.mp4"
