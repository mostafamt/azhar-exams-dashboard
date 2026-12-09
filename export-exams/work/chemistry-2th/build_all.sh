#!/bin/bash
# builds every exam; year from the META line (1447 -> 2026, 1446 -> 2025)
cd "$(dirname "$0")/../.."
W=work/chemistry-2th
rm -rf $W/out; mkdir -p $W/out
for f in $W/e*.txt; do
  b=$(basename $f .txt); n=${b:1}
  gov=$(head -1 $f | cut -d'|' -f2 | sed 's/^منطقة //; s/ /_/g')
  if head -1 $f | grep -q '١٤٤٧'; then y=2026; else y=2025; fi
  python tools/build.py "$f" "$W/out/كيمياء_2ث_علمي_${n}_منطقة_${gov}_${y}م.pdf" 2>&1 | sed "s|^|$b: |"
done
