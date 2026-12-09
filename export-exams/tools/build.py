#!/usr/bin/env python3
"""Build an Azhar-style exam PDF from simple line markup.

usage:  python tools/build.py EXAM.txt OUT.pdf [--src PAGES_DIR]

PAGES_DIR holds the rendered scan pages (P-01.png, P-02.png ...) used by IMG lines.
Default: the "src" folder next to EXAM.txt.  See CLAUDE.md for the markup.
"""
import sys, re, html, subprocess, os, tempfile, shutil, platform, pathlib
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FONTS = pathlib.Path(ROOT, 'fonts').as_uri()
SRC = None
AR = str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩')

CSS = r'''
__FONTFACE__@page { size: A4; margin: 24mm 15mm 14mm 15mm; }
* { box-sizing: border-box; }
body { font-family: "Noto Naskh Arabic", serif; font-weight: 700; font-size: 13.5pt; color: #000; background: #fff; margin: 0; line-height: 1.75; }
p { margin: 0 0 4px 0; }
.qh { font-size: 16.5pt; margin: 4px 0 6px 0; break-after: avoid; }
.sub { break-after: avoid; }
.sub { margin: 8px 0 4px 0; }
.item { margin: 6px 0 3px 0; }
.ind { padding-right: 22px; }
.ans { display: flex; align-items: flex-end; margin: 2px 0 8px 0; }
.ans .l { white-space: normal; }
.ans .f { flex: 1; border-bottom: 1.6px dotted #000; margin: 0 4px 8px 0; min-width: 40px; }
.line { border-bottom: 1.6px dotted #000; height: 30px; margin-bottom: 4px; }
.ch { display: grid; grid-template-columns: 1fr 1fr; column-gap: 18px; row-gap: 2px; margin: 2px 0 6px 0; padding-right: 22px; }
.ch.one { grid-template-columns: 1fr; }
.ch.four { grid-template-columns: repeat(4, auto); justify-content: space-between; }
.ch.three { grid-template-columns: repeat(3, 1fr); }
.ch div { display: flex; align-items: center; }
.c { display: inline-flex; width: 25px; height: 25px; min-width: 25px; border: 1.6px solid #000; border-radius: 50%; align-items: center; justify-content: center; margin-left: 8px; font-size: 11.5pt; line-height: 1; padding-top: 2px; }
.tf { display: flex; justify-content: space-between; align-items: baseline; margin: 2px 0 6px 0; gap: 14px; }
.tf .b { white-space: nowrap; letter-spacing: 1px; }
.tf.term { flex-wrap: wrap; }
.tf.term .b { margin-right: auto; }
.bank { border: 1.6px solid #000; border-radius: 8px; padding: 4px 12px; margin: 4px 0 8px 0; text-align: center; }
.cen { text-align: center; margin: 2px 0 6px 0; }
.pair { display: grid; grid-template-columns: 1fr 1fr; column-gap: 24px; padding-right: 22px; }
.rank { display: flex; direction: ltr; align-items: flex-end; gap: 6px; margin: 6px 22px 10px 0; font-family: "Liberation Serif"; }
.rank .f { flex: 1; border-bottom: 1.6px dotted #000; height: 22px; }
.ce { font-family: "Liberation Serif", serif; font-weight: 700; direction: ltr; unicode-bidi: isolate; white-space: nowrap; font-size: 0.98em; }
.ce sub, .ce sup { font-size: 0.68em; line-height: 0; }
table.mt { break-inside: avoid; width: 100%; border-collapse: collapse; margin: 6px 0 10px 0; }
table.mt th, table.mt td { border: 1.6px solid #000; padding: 4px 8px; vertical-align: top; text-align: right; }
table.mt th { text-align: center; }
table.mt.ansT td { height: 34px; }
table.mt.c td { text-align: center; vertical-align: middle; }
.fig { text-align: center; margin: 4px 0 8px 0; }
.fig img { max-width: 100%; }
.brk { break-before: page; }
.keep { break-inside: avoid; }
.end { text-align: center; margin-top: 16px; }
.q { font-family: "Amiri Quran", "Amiri", serif; font-weight: 400; font-size: 15.5pt; line-height: 2.3; text-align: justify; margin: 2px 0 6px 0; }
.q .lbl { font-family: "Noto Naskh Arabic"; font-weight: 700; font-size: 13.5pt; }
.qt { font-family: "Amiri Quran", "Amiri", serif; font-weight: 400; font-size: 14.5pt; }
.verse { display: flex; justify-content: center; gap: 46px; margin: 4px 0 8px 0; }
.q u, .qt u { text-decoration: none; border-bottom: 1.5px solid #000; }
u { text-decoration-thickness: 1.5px; } .frac { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; direction: rtl; } .frac > span:first-child { border-bottom: 1.5px solid #000; padding: 0 4px; }
.vec,.seg,.lin { display:inline-block; position:relative; line-height:1.15; border-top:1.4px solid #000; padding:2px 1px 0 1px; margin-top:3px; }
.vec::after { content:""; position:absolute; left:-1px; top:-1.4px; width:7px; height:1.4px; background:#000; transform:rotate(-32deg); transform-origin:left center; }
.lin::after { content:""; position:absolute; left:-1px; top:-1.4px; width:6px; height:1.4px; background:#000; transform:rotate(-32deg); transform-origin:left center; }
.lin::before { content:""; position:absolute; right:-1px; top:-1.4px; width:6px; height:1.4px; background:#000; transform:rotate(32deg); transform-origin:right center; }
.sqr { white-space:nowrap; display:inline-flex; align-items:flex-end; direction:ltr; unicode-bidi:isolate; } .sqr .rs { display:inline-block; transform:scaleX(-1); } .sqr .rr { direction:rtl; unicode-bidi:isolate; border-top:1.4px solid #000; padding:1px 2px 0 1px; margin-top:1px; }
.m { white-space:nowrap; } .intg { display:inline-flex; align-items:center; vertical-align:middle; margin:0 2px; } .intg .is { display:inline-block; transform:scaleX(-1); font-family:'Latin Modern Math'; font-weight:400; font-size:1.7em; line-height:1; } .intg .il { display:inline-flex; flex-direction:column; justify-content:space-between; font-size:0.62em; line-height:1.15; margin-right:1px; } .frac { font-size:0.82em; line-height:1.1; margin:0 2px; }
sub, sup { font-size:0.68em; line-height:0; }
.sec2 { background:#222; color:#fff; padding:3px 14px; margin:10px 0 8px 0; font-size:15pt; border-radius:3px; break-after:avoid; }
u.x { text-decoration-thickness: 1.5px; text-underline-offset: 5px; }
'''

CSS = CSS.replace('__FONTFACE__', '''@font-face { font-family: "Noto Naskh Arabic"; font-weight: 700; src: url("%(F)s/NotoNaskhArabic-Bold.ttf"); }
@font-face { font-family: "Noto Naskh Arabic"; font-weight: 400; src: url("%(F)s/NotoNaskhArabic-Regular.ttf"); }
@font-face { font-family: "Amiri Quran"; src: url("%(F)s/AmiriQuran.ttf"); }
@font-face { font-family: "Amiri"; src: url("%(F)s/Amiri-Regular.ttf"); }
@font-face { font-family: "Liberation Serif"; font-weight: 700; src: url("%(F)s/LiberationSerif-Bold.ttf"); }
@font-face { font-family: "Liberation Serif"; font-weight: 400; src: url("%(F)s/LiberationSerif-Regular.ttf"); }
@font-face { font-family: "Latin Modern Math"; src: url("%(F)s/latinmodern-math.otf"); }
''' % {'F': FONTS})
FONTFACE = '''@font-face { font-family: "Noto Naskh Arabic"; font-weight: 700; src: url("%(F)s/NotoNaskhArabic-Bold.ttf"); }
@font-face { font-family: "Noto Naskh Arabic"; font-weight: 400; src: url("%(F)s/NotoNaskhArabic-Regular.ttf"); }
@font-face { font-family: "Amiri Quran"; src: url("%(F)s/AmiriQuran.ttf"); }
@font-face { font-family: "Amiri"; src: url("%(F)s/Amiri-Regular.ttf"); }
@font-face { font-family: "Liberation Serif"; font-weight: 700; src: url("%(F)s/LiberationSerif-Bold.ttf"); }
@font-face { font-family: "Liberation Serif"; font-weight: 400; src: url("%(F)s/LiberationSerif-Regular.ttf"); }
@font-face { font-family: "Latin Modern Math"; src: url("%(F)s/latinmodern-math.otf"); }
''' % {'F': FONTS}

def ce(s):
    s = s.replace('<=>', '\x01').replace('->', '\x02')
    s = html.escape(s, quote=False)
    sups = []
    def keep_sup(m):
        sups.append(m.group(1) or m.group(2)); return f'\x03{len(sups)-1}\x04'
    s = re.sub(r'\^\{([^}]*)\}|\^([0-9]*[+\-−]+|[0-9]+)', keep_sup, s)
    s = re.sub(r'_\{([^}]*)\}', lambda m: '\x07' + m.group(1) + '\x08', s)
    s = re.sub(r'\((g|l|s|aq)\)', lambda m: '\x05'+m.group(1)+'\x06', s)
    s = re.sub(r'(?<=[A-Za-z\)\]])(\d+)', r'<sub>\1</sub>', s)
    s = re.sub('\x05(\\w+)\x06', r'<sub>(\1)</sub>', s)
    s = re.sub('\x07([^\x08]*)\x08', r'<sub>\1</sub>', s)
    s = re.sub('\x03(\\d+)\x04', lambda m: '<sup>' + html.escape(sups[int(m.group(1))].replace('-', '−')) + '</sup>', s)
    s = s.replace('\x01', ' ⇌ ').replace('\x02', ' ⟶ ')
    return f'<span class="ce">{s}</span>'

AUTO = re.compile(r'\(?[A-Za-z0-9][A-Za-z0-9.()+−×/=,% -]*[A-Za-z0-9%)]|[A-Za-z]')
def _wrap(m):
    t = m.group(0); pre = post = ''
    while t.endswith(')') and t.count(')') > t.count('('): post = ')' + post; t = t[:-1]
    while t.startswith('(') and t.count('(') > t.count(')'): pre += '('; t = t[1:]
    t2 = t.rstrip(' '); post = t[len(t2):] + post; t = t2
    return pre + '<span class="ce">' + t + '</span>' + post
def inl(t, auto=True):
    # keep chemical formulas ([[...]], which may use _{..} / ^{..}) away from the Quran-brace rules
    chem = []
    t = re.sub(r'\[\[.*?\]\](?!\])', lambda m: chem.append(m.group(0)) or f'\x0e{len(chem)-1}\x0f', t)
    t = re.sub(r'\{\{(.*?)\}\}', lambda m: '<span class="qt">﴿' + m.group(1) + '﴾</span>', t)
    t = re.sub(r'(?<!\{)\{([^{}]+)\}(?!\})', lambda m: '<span class="qt">﴿' + m.group(1) + '﴾</span>', t)
    for _ in range(3):
        t = re.sub(r'\[v:([^\[\]]*)\]', r'<span class="vec">\1</span>', t)
        t = re.sub(r'\[s:([^\[\]]*)\]', r'<span class="seg">\1</span>', t)
        t = re.sub(r'\[l:([^\[\]]*)\]', r'<span class="lin">\1</span>', t)
        t = re.sub(r'\[i:([^\[\]~]*)~([^\[\]]*)\]', r'<span class="intg"><span class="is">∫</span><span class="il"><span>\1</span><span>\2</span></span></span>', t)
        t = t.replace('[i]', '<span class="intg"><span class="is">∫</span></span>')
        t = re.sub(r'«L:(.*?)»', r'<span style="direction:ltr;unicode-bidi:isolate-override">\1</span>', t)
        t = re.sub(r'\[_:([^\[\]]*)\]', r'<sub>\1</sub>', t)
        t = re.sub(r'\[\^:([^\[\]]*)\]', r'<sup>\1</sup>', t)
        t = re.sub(r'\[r:([^\[\]]*)\]', r'<span class="sqr"><span class="rr">\1</span><span class="rs">√</span></span>', t)
        t = re.sub(r'\[f:([^\[\]~]*)~([^\[\]]*)\]', r'<span class="frac"><span>\1</span><span>\2</span></span>', t)
    auto = False
    t = re.sub('\x0e(\\d+)\x0f', lambda m: chem[int(m.group(1))], t)
    parts = re.split(r'(\[\[.*?\]\](?!\]))', t)
    out = []
    for p in parts:
        if p.startswith('[[') and p.endswith(']]'):
            out.append(ce(p[2:-2]))
        else:
            if auto:
                p = ''.join(q if re.fullmatch(r'&\w+;|<[^>]+>', q) else AUTO.sub(_wrap, q) for q in re.split(r'(&\w+;|<[^>]+>)', p))
            out.append(p)
    return ''.join(out)

def vis_len(t):
    t = re.sub(r'\[\[(.*?)\]\](?!\])', lambda m: m.group(1) + 'x' * (len(m.group(1)) // 2), t)
    return len(re.sub(r'<[^>]+>|&\w+;', '', t))

LET = ['أ', 'ب', 'جـ', 'د', 'هـ', 'و']
LETN = ['١', '٢', '٣', '٤', '٥', '٦']
QN = {}

def build(src):
    lines = [l.rstrip('\n') for l in open(src, encoding='utf-8')]
    meta = None; body = []; cur = None; first_q = True; figs = 0
    def flush():
        nonlocal cur
        if cur is not None:
            body.append('<div class="keep">' + ''.join(cur) + '</div>'); cur = None
    def emit(h):
        (cur if cur is not None else body).append(h)
    for raw in lines:
        if not raw.strip() or raw.lstrip().startswith('//'):
            continue
        if raw.startswith('META '):
            meta = raw[5:].split('|'); continue
        tag, _, rest = raw.partition(' ')
        if raw.startswith('<'):
            flush(); body.append(inl(raw, False)); continue
        if tag == '#':
            flush()
            hq, _, ins = rest.partition('|')
            body.append(f'<div class="qh"{"" if first_q else " style=\"margin-top:14px\""}>[{hq}]:{(" <span style=\"font-size:14pt\">" + inl(ins) + "</span>") if ins else ""}</div>')
            first_q = False
        elif tag == '#c':   # question heading without page break
            flush(); body.append(f'<div class="qh" style="margin-top:12px">[{rest}]:</div>')
        elif tag == 'BRK':
            flush(); body.append('<div class="brk"></div>')
        elif tag == '##':
            flush(); cur = [f'<p class="sub">{inl(rest)}</p>']
        elif tag == '-':
            flush(); cur = [f'<p class="item">{inl(rest)}</p>']
        elif tag == 'P':
            emit(f'<p>{inl(rest)}</p>')
        elif tag == 'Q':
            flush(); body.append(f'<p class="q">{inl(rest)}</p>')
        elif tag == 'V':
            a, b = rest.split('|')
            emit(f'<div class="verse"><span>{inl(a)}</span><span>{inl(b)}</span></div>')
        elif tag == 'C':
            emit(f'<div class="cen">{inl(rest)}</div>')
        elif tag == 'BANK':
            emit(f'<div class="bank">( {inl(rest)} )</div>')
        elif tag in ('O', 'ON', 'O1', 'O2', 'O3', 'O4', 'ON1', 'ON2', 'ON3', 'ON4'):
            opts = rest.split('|')
            labs = LETN if tag.startswith('ON') else LET
            ml = max(vis_len(o) for o in opts)
            if tag[-1] in '1234':
                cls = {'1': 'one', '2': '', '3': 'three', '4': 'four'}[tag[-1]]
            else:
                cls = 'four' if ml <= 15 and len(opts) == 4 else 'three' if ml <= 20 and len(opts) == 3 else ('' if ml <= 34 else 'one')
            emit(f'<div class="ch {cls}">' + ''.join(f'<div><span class="c">{labs[i]}</span><span>{inl(o)}</span></div>' for i, o in enumerate(opts)) + '</div>')
        elif re.fullmatch(r'L\d*', tag):
            n = int(tag[1:] or 1)
            if rest:
                emit(f'<div class="ind"><div class="ans"><span class="l">{inl(rest)}</span><span class="f"></span></div></div>')
                n -= 1
            emit('<div class="ind">' + '<div class="line"></div>' * n + '</div>' if n > 0 else '')
        elif tag == 'TERM':
            flush(); body.append(f'<div class="tf term"><span>{inl(rest)}</span><span class="b">( ................................ )</span></div>')
        elif tag == 'TF':
            flush(); body.append(f'<div class="tf"><span>{inl(rest)}</span><span class="b">(&emsp;&emsp;)</span></div>')
        elif tag == 'PAIR':
            a, b = rest.split('|')
            emit(f'<div class="pair"><div class="ans"><span class="l">{inl(a)}</span><span class="f"></span></div><div class="ans"><span class="l">{inl(b)}</span><span class="f"></span></div></div>')
        elif tag == 'RANK':
            n = int(rest or 4)
            emit('<div class="rank">' + ' &lt; '.join(['<span class="f"></span>'] * n) + '</div>')
        elif tag == 'IMG':
            p, x0, y0, x1, y1, w = rest.split(',')
            figs += 1
            im = Image.open(find_page(int(p))).crop((int(x0), int(y0), int(x1), int(y1))).convert('L')
            # whiten paper / pink tint
            im = im.point(lambda v: 255 if v > 175 else v)
            fn = os.path.join(TMP, f'fig{figs}.png'); im.save(fn)
            emit(f'<div class="fig"><img src="{pathlib.Path(fn).as_uri()}" style="width:{w}mm"></div>')
        elif tag == 'END':
            flush(); body.append('<p class="end">انتهت الأسئلة</p>')
        else:
            raise SystemExit(f'bad line: {raw}')
    flush()
    return meta, '\n'.join(body)

def find_page(n):
    for name in (f'P-{n:02d}.png', f'P-{n}.png', f'P-{n:03d}.png'):
        f = os.path.join(SRC, name)
        if os.path.exists(f):
            return f
    raise SystemExit(f'IMG: page {n} not found in {SRC}')

def find_chrome():
    env = os.environ.get('CHROME')
    if env:
        return env
    for name in ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'msedge'):
        p = shutil.which(name)
        if p:
            return p
    cands = [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        r'C:\Program Files\Google\Chrome\Application\chrome.exe',
        r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
        r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    ]
    for c in cands:
        if os.path.exists(c):
            return c
    raise SystemExit('Chrome/Edge not found. Set the CHROME environment variable to its path.')

def chrome(htmlfile, pdf):
    r = subprocess.run([find_chrome(), '--headless', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer',
                        '--allow-file-access-from-files', f'--print-to-pdf={pdf}', pathlib.Path(htmlfile).as_uri()],
                       capture_output=True)
    if not os.path.exists(pdf):
        raise SystemExit('Chrome failed: ' + r.stderr.decode(errors='ignore')[-800:])

def npages(pdf):
    from pypdf import PdfReader
    return len(PdfReader(pdf).pages)

def lint(src):
    """Warn about the classic mistakes (see CLAUDE.md > Pitfalls)."""
    bad = 0
    for i, l in enumerate(open(src, encoding='utf-8'), 1):
        l = l.rstrip('\n')
        if re.match(r'^ON? .*[.)}\]][124]$', l):
            print(f'  ! line {i}: column count must be a tag suffix (O2 ...), not at the end of the line'); bad += 1
        if re.match(r'^O', l) and re.search(r'\[f:[^\]]*\|', l):
            print(f'  ! line {i}: use ~ inside [f:..] fractions, | splits options'); bad += 1
    return bad

HEAD_TPL = '{prefix} – {dawr} ({year})&nbsp;&nbsp; {subject}'

if __name__ == '__main__':
    args = sys.argv[1:]
    if '--src' in args:
        i = args.index('--src'); SRC = os.path.abspath(args[i + 1]); del args[i:i + 2]
    if len(args) != 2:
        raise SystemExit(__doc__)
    src, out = args
    if SRC is None:
        SRC = os.path.join(os.path.dirname(os.path.abspath(src)), 'src')
    lint(src)
    TMP = tempfile.mkdtemp()
    meta, body = build(src)
    base = pathlib.Path(os.path.abspath(src)).parent
    body = re.sub(r'<img src="(?!file:|https?:|data:)([^"]+)"', lambda m: '<img src="' + (base / m.group(1)).as_uri() + '"', body)
    if meta is None or len(meta) != 4:
        raise SystemExit('META must be:  META prefix|dawr|year|subject   (see CLAUDE.md)')
    prefix, dawr, year, subject = [m.strip() for m in meta]
    head = HEAD_TPL.format(prefix=prefix, dawr=dawr, year=year, subject=subject)
    hb = os.path.join(TMP, 'body.html')
    open(hb, 'w', encoding='utf-8').write(f'<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>{CSS}</style></head><body>{body}</body></html>')
    bp = os.path.join(TMP, 'body.pdf'); chrome(hb, bp)
    N = npages(bp)
    pages = ''.join(f'<div class="pg"><div class="hb">{head}&nbsp;&nbsp; ( الصفحة {str(i).translate(AR)} من {str(N).translate(AR)} )</div></div>' for i in range(1, N + 1))
    hh = os.path.join(TMP, 'hdr.html')
    open(hh, 'w', encoding='utf-8').write('''<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><style>''' + FONTFACE + '''
@page{size:A4;margin:0} body{margin:0}
.pg{width:210mm;height:297mm;position:relative;break-after:page;overflow:hidden}
.pg:last-child{break-after:auto}
.hb{position:absolute;top:10mm;left:15mm;right:15mm;height:9.5mm;border:1.8px solid #000;border-radius:7px;
font-family:"Noto Naskh Arabic";font-weight:700;font-size:10pt;display:flex;align-items:center;justify-content:center;padding-top:1px}
</style></head><body>''' + pages + '</body></html>')
    hp = os.path.join(TMP, 'hdr.pdf'); chrome(hh, hp)
    from pypdf import PdfReader, PdfWriter
    b = PdfReader(bp); h = PdfReader(hp); w = PdfWriter()
    assert len(b.pages) == len(h.pages)
    for p, q in zip(b.pages, h.pages):
        w.add_page(p).merge_page(q)  # pypdf 7: merge only onto a page already in the writer
    w.add_metadata({'/Title': f'{prefix} - {subject} - {dawr} ({year})'})
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    w.write(out)
    shutil.rmtree(TMP, ignore_errors=True)
    print(out, N, 'pages')
