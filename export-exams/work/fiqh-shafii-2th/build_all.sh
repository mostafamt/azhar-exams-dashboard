#!/bin/bash
# builds every exam: e = scientific, a = literary
cd "$(dirname "$0")/../.."
W=work/fiqh-shafii-2th
rm -rf $W/out; mkdir -p $W/out/scientific $W/out/literary
for f in $W/e*.txt $W/a*.txt; do
  b=$(basename $f .txt); n=${b:1}
  gov=$(head -1 $f | cut -d'|' -f2 | sed 's/^منطقة //; s/ /_/g')
  if [[ $b == e* ]]; then o="$W/out/scientific/فقه_شافعي_علمي_2ث_${n}_منطقة_${gov}_2024م.pdf"
  else o="$W/out/literary/فقه_شافعي_أدبي_2ث_${n}_منطقة_${gov}_2024م.pdf"; fi
  python tools/build.py "$f" "$o" 2>&1 | sed "s|^|$b: |"
done
