#!/bin/sh
# 由九宫格阴影图重建 public/sdf/*.png。先跑 scripts/export-face-template.mjs 导出模板。PY=python 解释器
for p in pixiv-sample:pixiv seed-san:seed; do m=${p%:*}; g=tests/nano/assets/face_grid_${p#*:}.webp; i=0; a=""
for d in 20 40 55 70 80 90 105 125 150; do a="$a $d=$g#$((i/3)),$((i%3)),3"; i=$((i+1)); done
${PY:-python3} tests/nano/tools/face_sdf.py public/sdf/$m.png tests/gpu/out/face_template_$m.png $a; done
