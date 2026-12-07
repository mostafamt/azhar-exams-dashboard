#!/usr/bin/env python3
"""Render a built exam PDF to PNG pages (and one overview sheet) to check the layout.

usage:  python tools/preview.py OUT.pdf [PREVIEW_DIR]
"""
import sys, os
import pymupdf as fitz
from PIL import Image

pdf = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(pdf)), '_preview')
os.makedirs(out, exist_ok=True)
doc = fitz.open(pdf); ims = []
for i, page in enumerate(doc, 1):
    pix = page.get_pixmap(matrix=fitz.Matrix(1.1, 1.1))
    f = os.path.join(out, f'page-{i}.png'); pix.save(f); ims.append(Image.open(f).convert('RGB'))
w, h = ims[0].size; cols = min(4, len(ims)); rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (w * cols, h * rows), 'white')
for j, im in enumerate(ims):
    sheet.paste(im, ((j % cols) * w, (j // cols) * h))
sheet = sheet.resize((sheet.width // 2, sheet.height // 2))
sheet.save(os.path.join(out, 'overview.png'))
print(f'{len(ims)} pages -> {out}')
