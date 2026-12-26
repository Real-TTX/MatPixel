#!/bin/bash
# Krita and GIMP open what the editor saved; the pictures they make of it are compared with the finished picture inside the file.
#   bash tests/e2e/others.sh <folder with "Alles drin.ora", ".psd", ".matpixel" of flow.js save> <folder for the pictures>
set -u
from=$1; to=$2; mkdir -p "$to"; to=$(realpath "$to"); failed=0
export HOME=$to/home QT_QPA_PLATFORM=offscreen LC_ALL=C.UTF-8; mkdir -p "$HOME"
cp "$from/Alles drin.ora" "$to/plain.ora"; cp "$from/Alles drin.psd" "$to/layers.psd"
cp "$from/Alles drin.matpixel" "$to/renamed.ora"      # what the README promises: renamed other programs open it
unzip -p "$to/plain.ora" mergedimage.png > "$to/want.png"

check() { # name, picture
  if [ ! -s "$2" ]; then echo "FAILED $1: no picture"; failed=1; return; fi
  local size want off
  size=$(identify -format '%wx%h' "$2[0]"); want=$(identify -format '%wx%h' "$to/want.png")
  [ "$size" = "$want" ] || { echo "FAILED $1: $size instead of $want"; failed=1; return; }
  # how many pixels differ by more than 4 %, on white
  off=$(compare -metric AE -fuzz 4% <(convert "$to/want.png" -background white -flatten png:-) <(convert "$2[0]" -background white -flatten png:-) null: 2>&1 | awk '{print int($1)}')
  local all=$(( ${size%x*} * ${size#*x} )); echo "$1: $off of $all pixels differ"
  [ $((off * 100)) -le "$all" ] || { echo "FAILED $1: more than 1 %"; failed=1; }
}

for f in plain.ora renamed.ora layers.psd; do
  timeout 180 xvfb-run -a krita "$to/$f" --export --export-filename "$to/krita-$f.png" > "$to/krita-$f.log" 2>&1
  check "Krita $f" "$to/krita-$f.png"
  timeout 180 gimp-console -i --quit --batch-interpreter=python-fu-eval -b "
from gi.repository import Gio
image = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path('$to/$f'))
print('layers', [l.get_name() for l in image.get_layers()])
Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, image, Gio.File.new_for_path('$to/gimp-$f.png'), None)
" > "$to/gimp-$f.log" 2>&1
  check "GIMP $f" "$to/gimp-$f.png"; grep -h layers "$to/gimp-$f.log" || tail -5 "$to/gimp-$f.log"
done
exit $failed
