#!/bin/bash
# Joins output/chapters/*.webm (in order) into output/product-tour.webm and product-tour.mp4.
# Uses an ffmpeg that has libx264 + libvpx (default: the static ffmpeg shipped with the Kilo Code VS Code extension;
# override with FFMPEG=/path/to/ffmpeg). Playwright's own bundled ffmpeg can only encode VP9 and has no concat filter,
# but it CAN join the chapters (same codec/size) without re-encoding:  PW_FFMPEG=1 ./join-video.sh
set -e
cd "$(dirname "$0")/output"
FF=${FFMPEG:-/home/bjit/.vscode/extensions/kilocode.kilo-code-7.10.0-linux-x64/bin/ffmpeg}
[ -n "$PW_FFMPEG" ] && FF=$(ls ~/.cache/ms-playwright/ffmpeg-*/ffmpeg-linux | tail -1)
ls chapters/*.webm | sort | sed "s#^#file '$PWD/#; s#\$#'#" > /tmp/demo-concat.txt
# re-encode while joining so timestamps are clean (VP9 webm), then an H.264 mp4 for easy sharing
$FF -y -loglevel error -f concat -safe 0 -i /tmp/demo-concat.txt -c:v libvpx-vp9 -b:v 0 -crf 30 -deadline good -cpu-used 4 -r 25 -an product-tour.webm
echo "wrote product-tour.webm"
if $FF -hide_banner -encoders 2>/dev/null | grep -q libx264; then
  $FF -y -loglevel error -i product-tour.webm -c:v libx264 -crf 22 -preset medium -pix_fmt yuv420p -movflags +faststart product-tour.mp4
  echo "wrote product-tour.mp4"
fi
