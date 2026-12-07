#!/usr/bin/env python3
"""Crop a figure from a scan page and clean it (remove speckles / light tint / watermark dots).

usage:  python tools/clean_fig.py work/X/src/P-06.png x0,y0,x1,y1 work/X/fig_map.png [--thr 150] [--min 40]

Coordinates are in the 1300-px page render. Output is upscaled 2.5x for sharpness.
Use the result in markup:  <div class="fig"><img src="fig_map.png" style="width:85mm"></div>
(relative src paths are resolved from the exam .txt folder by build.py)
"""
import sys, argparse
import numpy as np
from PIL import Image
from scipy import ndimage

ap = argparse.ArgumentParser()
ap.add_argument('page'); ap.add_argument('box'); ap.add_argument('out')
ap.add_argument('--thr', type=int, default=150, help='darker than this = ink')
ap.add_argument('--min', type=int, default=40, help='drop ink blobs smaller than this (pixels)')
a = ap.parse_args()

x0, y0, x1, y1 = map(int, a.box.split(','))
im = Image.open(a.page).convert('L').crop((x0, y0, x1, y1))
im = im.resize((im.width * 5 // 2, im.height * 5 // 2), Image.LANCZOS)
arr = np.array(im)
ink = arr < a.thr
lab, n = ndimage.label(ink, structure=np.ones((3, 3)))
sizes = ndimage.sum(ink, lab, range(1, n + 1))
keep = np.zeros(n + 1, bool); keep[1:] = sizes >= a.min * 6
arr = np.where(keep[lab], arr, 255)
arr = np.where(arr > 200, 255, arr).astype('uint8')
Image.fromarray(arr).save(a.out)
print('saved', a.out, Image.fromarray(arr).size)
