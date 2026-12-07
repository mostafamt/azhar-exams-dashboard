#!/usr/bin/env python3
"""Render scanned PDF pages to PNG images for reading/transcribing and for IMG crops.

usage:  python tools/render.py BOOK.pdf WORK_DIR [--width 1300] [--pages 3-10]

Writes WORK_DIR/src/P-01.png, P-02.png ... (always 2-digit numbering, P-100.png after 99).
Also writes WORK_DIR/src/contact-N.png sheets (14 thumbnails each) to find exam boundaries fast.
"""
import sys, os, argparse
import pymupdf as fitz
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('pdf'); ap.add_argument('work')
ap.add_argument('--width', type=int, default=1300)
ap.add_argument('--pages', default=None, help='e.g. 3-10')
a = ap.parse_args()

out = os.path.join(a.work, 'src'); os.makedirs(out, exist_ok=True)
doc = fitz.open(a.pdf)
first, last = 1, doc.page_count
if a.pages:
    x, _, y = a.pages.partition('-'); first = int(x); last = int(y or x)
files = []
for n in range(first, last + 1):
    page = doc[n - 1]
    zoom = a.width / page.rect.width
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom))
    f = os.path.join(out, f'P-{n:02d}.png'); pix.save(f); files.append(f)
print(f'{len(files)} pages -> {out}')

# contact sheets: 7 x 2 thumbnails
for k in range(0, len(files), 14):
    ims = [Image.open(f).convert('RGB').resize((260, 368)) for f in files[k:k + 14]]
    sheet = Image.new('RGB', (260 * 7, 368 * 2), 'white')
    for j, im in enumerate(ims):
        sheet.paste(im, ((j % 7) * 260, (j // 7) * 368))
    sheet.save(os.path.join(out, f'contact-{k // 14 + 1}.png'))
