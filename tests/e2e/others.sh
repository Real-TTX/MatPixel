#!/bin/bash
# Krita and GIMP open what the editor saved; the pictures they make of it are compared with the finished picture inside the file.
#   bash tests/e2e/others.sh <folder with "Alles drin.ora", ".psd", ".matpixel" of flow.js save> <folder for the pictures>
set -u
from=$1; to=$2; mkdir -p "$to"; to=$(realpath "$to"); failed=0
export HOME=$to/home QT_QPA_PLATFORM=offscreen LC_ALL=C.UTF-8; mkdir -p "$HOME"
cp "$from/Alles drin.ora" "$to/plain.ora"; cp "$from/Alles drin.psd" "$to/layers.psd"
cp "$from/Alles drin.matpixel" "$to/renamed.ora"      # what the README promises: renamed other programs open it
unzip -p "$to/plain.ora" mergedimage.png > "$to/want.png"

flat() { convert "$1" -background white -alpha remove -alpha off -depth 8 "$2"; }
flat "$to/want.png" "$to/want-flat.png"

# The share of pixels that differ by more than 4 %, on white. Krita has to show the same, only in a PSD it forgets the opacity of groups. GIMP mixes what is half transparent in
# linear light (it gets lighter than in every other program) and leaves out the shadow of a PSD, so there it is a rough check: the size, the place of everything, the layers.
check() { # name, picture, most differing pixels in %
  if [ ! -s "$2" ]; then echo "FAILED $1: no picture"; failed=1; return; fi
  flat "$2" "$2.flat.png"
  local size want off all
  size=$(identify -format '%wx%h' "$2.flat.png"); want=$(identify -format '%wx%h' "$to/want-flat.png")
  [ "$size" = "$want" ] || { echo "FAILED $1: $size instead of $want"; failed=1; return; }
  off=$(compare -metric AE -fuzz 4% "$to/want-flat.png" "$2.flat.png" null: 2>&1)
  [[ $off =~ ^[0-9] ]] || { echo "FAILED $1: $off"; failed=1; return; }
  off=$(awk '{ printf "%d", $1 }' <<< "$off"); all=$(( ${size%x*} * ${size#*x} ))
  echo "$1: $off of $all pixels differ ($(( off * 1000 / all )) per mille)"
  [ $((off * 100)) -le $((all * $3)) ] || { echo "FAILED $1: more than $3 %"; failed=1; }
}

# the check itself: a picture that is clearly another one must not pass
convert "$to/want-flat.png" -negate "$to/other.png"; before=$failed; check 'the opposite (has to fail)' "$to/other.png" 1; [ "$failed" = 1 ] || { echo 'FAILED the comparison sees no difference'; exit 1; }; failed=$before

for f in plain.ora renamed.ora layers.psd; do
  timeout 180 xvfb-run -a env QT_QPA_PLATFORM=xcb krita "$to/$f" --export --export-filename "$to/krita-$f.png" > "$to/krita-$f.log" 2>&1 || tail -5 "$to/krita-$f.log"
  check "Krita $f" "$to/krita-$f.png" $([ "$f" = layers.psd ] && echo 6 || echo 0)
  timeout 180 gimp-console -i --quit --batch-interpreter=python-fu-eval -b "
from gi.repository import Gio
image = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path('$to/$f'))
print('layers', [l.get_name() for l in image.get_layers()])
Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, image, Gio.File.new_for_path('$to/gimp-$f.png'), None)
" > "$to/gimp-$f.log" 2>&1
  check "GIMP $f" "$to/gimp-$f.png" 25; grep -h layers "$to/gimp-$f.log" || tail -5 "$to/gimp-$f.log"
done
exit $failed
