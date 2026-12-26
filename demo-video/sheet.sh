#!/bin/bash
# Contact sheet of N evenly spaced frames: sheet.sh video.webm out.png [cols] [rows]
FF=${FFMPEG:-/home/bjit/.vscode/extensions/kilocode.kilo-code-7.10.0-linux-x64/bin/ffmpeg}
V="$1"; O="$2"; C=${3:-3}; R=${4:-3}
D=$($FF -i "$V" 2>&1 | grep -o 'Duration: [0-9:.]*' | cut -d' ' -f2 | awk -F: '{print $1*3600+$2*60+$3}')
N=$((C*R)); FPS=$(awk -v n=$N -v d=$D 'BEGIN{print n/d}')
$FF -y -loglevel error -i "$V" -vf "fps=$FPS,scale=640:-1,tile=${C}x${R}" -frames:v 1 "$O"
echo "duration ${D}s -> $O"
