# Azhar exam re-typesetting project

Goal: take scanned exam pages from books (PDF scans, photos) and re-typeset each exam as a clean
A4 PDF that looks like the official Al-Azhar booklet: white page, rounded header box on every page,
`[السؤال الأول]:` question headings, options in circles, dotted answer lines.
**Each exam = its own PDF.** Text is retyped (not pasted images); only diagrams are cropped from the scan.

## Folder layout

```
tools/build.py     markup (.txt) -> PDF            python tools/build.py work/X/e01.txt work/X/out/NAME.pdf
tools/render.py    scan PDF -> work/X/src/P-NN.png  python tools/render.py BOOK.pdf work/X
tools/preview.py   built PDF -> PNG pages           python tools/preview.py work/X/out/NAME.pdf
tools/clean_fig.py crop + despeckle a diagram       python tools/clean_fig.py src/P-06.png x0,y0,x1,y1 fig.png
fonts/             bundled fonts (no install needed)
examples/          three finished exams: booklet_nahw, plain_biology, math_applied
work/              one sub-folder per uploaded book/file (create it)
```

Requirements: Python 3 + `pip install -r requirements.txt`, and Google Chrome or Edge
(auto-detected; otherwise set env `CHROME` to the browser path).

## Workflow (do this for every new file)

1. `python tools/render.py "<book.pdf>" work/<short-name>` → pages in `work/<name>/src/`.
   Look at `src/contact-*.png` first to find where each exam starts (big coloured banner with
   the exam title / number). If the file is a single page, skip the contact sheet.
2. Read each page image **one at a time** (Read tool on `src/P-NN.png`) and transcribe it straight
   into `work/<name>/eNN.txt` (append as you go; do not keep long notes in chat).
3. Build: `python tools/build.py work/<name>/e01.txt "work/<name>/out/<file name>.pdf"`.
   The builder prints lint warnings — fix them.
4. Check: `python tools/preview.py <out.pdf>` and look at `_preview/overview.png` (and any page
   with a table, figure, math, or many options). Zoom crops when something looks off.
5. When the whole file is done: zip `out/*.pdf` and report briefly (Egyptian Arabic, short):
   which exams, page counts, anything skipped/uncertain (partial exam at the end of the file,
   unreadable figure, original typos kept).

Keep turns lean: never re-read pages you already transcribed, never dump whole files to chat.

## Two output styles — ask if unclear

* **Booklet** (ورقة أسئلة وإجابة / بوكليت): certificate exams (الشهادة الثانوية الأزهرية) and any
  source that already has answer lines. Add `L` answer lines under open questions, `TF` brackets,
  `TERM` brackets, labelled lines like `L تصويب الخطأ:` / `L التعليل:` exactly as the source shows.
* **Plain question sheet** (ورقة أسئلة عادية): region/term exams from books that have no answer
  space (e.g. "امتحان (القاهرة) الصف الثاني الثانوي"). **No `L` lines, no `TERM` brackets.**
  Keep only what the source shows: options in circles, `TF` brackets, `........` blanks in
  "أكمل" sentences. The user explicitly said these are "not booklet".

## Header (META line, first line of every exam file)

```
META <prefix>|<الدور/المنطقة>|<year>|<subject>
```
Rendered on every page as: `prefix – الدور (year)   subject   ( الصفحة ١ من ٥ )`

| Source | Example META |
|---|---|
| Thanaweya Azhar certificate | `META امتحان الشهادة الثانوية الأزهرية\|الدور الأول\|١٤٤٦هـ - ٢٠٢٥م\|النحو - القسم العلمي` |
| Ministry/region term exam | `META امتحان الصف الثاني الثانوي\|منطقة الجيزة\|١٤٤٦هـ - ٢٠٢٥م\|النحو - القسم الأدبي – الفصل الدراسي الأول` |
| Preparatory | `META امتحان الصف الثالث الإعدادي\|منطقة القاهرة\|١٤٤٧هـ - ٢٠٢٦م\|التفسير والحديث – الفصل الدراسي الأول` |
| Model exams | `META امتحان الشهادة الثانوية الأزهرية\|نموذج تجريبي (موقع الأزهر)\|١٤٤٦هـ - ٢٠٢٥م\|النحو - القسم الأدبي` |
| Older / modified system | `...\|الدور الأول (نظام معدل)\|١٤٤٥هـ - ٢٠٢٤م\|...` |

* Year: Hijri + Gregorian with Arabic-Indic digits (`١٤٤٦هـ - ٢٠٢٥م`). If the source gives only
  one, add the other (1446 = 2025, 1445 = 2024, 1444 = 2023, 1443 = 2022 …; term 1 of 1447 = 2026).
* **Do not add the "الزمن: ساعتان" line** (user asked to remove it).
* File names: Gregorian year, underscores, subject first, e.g.
  `نحو_أدبي_45_الدور_الثاني_2019م.pdf`, `تفسير_وحديث_3ع_01_منطقة_القاهرة_2026م.pdf`,
  `أحياء_2ث_02_منطقة_الجيزة_2024م.pdf`, `رياضيات_تطبيقية_03_الدور_الأول_2024م.pdf`.
  Number exams in book order. A partial exam (file ends mid-exam): build what exists, add `_ناقص`
  to the name, and tell the user — or skip it if only 1–2 lines exist.

## Markup reference (one element per line)

| Line | Meaning |
|---|---|
| `// text` | comment, ignored |
| `# السؤال الأول` | question heading `[السؤال الأول]:` |
| `# السؤال الأول\|اختر الإجابة الصحيحة:` | heading + instruction on the same line (math style) |
| `## (أ) text` | sub-question (bold) |
| `- ١- text` | numbered item |
| `P text` | paragraph |
| `C text` | centred line |
| `Q <span class="lbl">قال تعالى: </span>﴿...﴾` | long Quran passage (Amiri Quran font). Use `<u>word</u>` to underline |
| `V first hemistich\|second hemistich` | verse of poetry in two halves (add tashkeel like the source) |
| `O a\|b\|c\|d` | options with circled أ ب جـ د |
| `ON a\|b\|c\|d` | options with circled ١ ٢ ٣ ٤ |
| `O1 …` / `O2 …` / `O4 …` | force 1 / 2 / 4 options per row (**tag suffix**, never at line end) |
| `TF statement` | statement with `(   )` box at the left |
| `TERM definition` | definition with `( ........ )` for the term (booklet only) |
| `L` / `L3` / `L2 التعليل:` | 1 / 3 dotted lines; with text = labelled line(s) |
| `PAIR a\|b` | two labelled answer fields side by side |
| `BANK w1 - w2 - w3` | word bank in a box |
| `RANK 4` | `□ < □ < □ < □` ordering line |
| `IMG page,x0,y0,x1,y1,widthmm` | crop from `src/P-NN.png` (pixel coords of the 1300-px render) |
| `<table class="mt">…</table>` | raw HTML table (matching columns, "صل" questions). Any line starting `<` is raw HTML |
| `<div class="sec">…</div>` / `<div class="sec2">…</div>` | section banner (framed / dark), e.g. أولًا: التفسير, أولًا: الاستاتيكا |
| `BRK` | page break |
| `END` | `انتهت الأسئلة` |

### Inline markup (inside any line)

| Markup | Result |
|---|---|
| `{verse text}` or `{{…}}` | inline Quran in ﴿ ﴾ with Quran font |
| `<u>x</u>` | underline (words "تحته خط") |
| `[v:ق]` | vector (arrow over) · `[s:أ ب]` segment (bar) · `[l:أ ب]` straight line (↔) |
| `[_:١]` subscript · `[^:٢]` superscript | e.g. `ق[_:١]`, `هـ[^:٢]` |
| `[f:a~b]` | fraction a/b — **use `~`, never `\|`** (`\|` splits options) |
| `[r:٣]` | square root drawn the Arabic way (mirrored √, bar over the content) |
| `[i:upper~lower]` / `[i]` | integral with/without limits (mirrored ∫) |
| `«L:...»` | force left-to-right (intervals `]٣ ، ١٣[`, Latin formulas: `«L:CO[_:2]»`, `«L:pH»`) |
| `[[H2SO4]]` | chemical formula (auto subscripts, `^{2+}` charges, `->`, `<=>`) |
| `&emsp;` | spacing between short items on one line |

Nesting works: `[f:٣[r:٢]~٢]`, `[v:ق[_:١]]`.

## Transcription rules

* Retype faithfully. **Keep original typos/wording** (mention notable ones to the user once).
* Honorific ligature glyphs (ﷺ stays as is); write others in words: «رضي الله عنه / عنها / عنهما»,
  «رحمه الله», «عليه السلام». Never use a "~" placeholder.
* Quran: type the verse in Uthmani script (as in the mushaf), not OCR of the scan; wrap inline
  verses in `{…}`. Tell the user verses were retyped so they can glance over them.
* Keep the source's numbering style ((أ)(ب)(جـ), ١- ٢-), option letters, and question order.
* Fill-in blanks: `........................`.
* Matching ("صل") and comparison grids → `<table class="mt">`. Empty answer column = empty `<td>`.
* Diagrams: prefer `IMG` crops. If the crop is blurry, cut off, or missing labels, **redraw it as
  inline SVG** (a raw `<div class="fig"><svg …>…</svg></div>` line) with every label/number from the
  source; draw roots with a path (mirrored), not the √ glyph. For dotted/noisy scans use
  `python tools/clean_fig.py src/P-06.png x0,y0,x1,y1 fig_name.png` and insert it with
  `<div class="fig"><img src="fig_name.png" style="width:85mm"></div>` (path relative to the .txt).
* Ignore book chrome: page numbers, publisher logos, Telegram/Watermarkly watermarks, mascots,
  "الزمن" boxes, answer keys.

## Pitfalls already hit (check before sending)

1. Column hint written at the end of an option line (`O a|b|c|d2`) prints a stray "2". Put it in
   the tag: `O2 a|b|c|d`. The builder lints this.
2. `|` inside `[f:…]` breaks options → use `~`.
3. Long Arabic options in 4 columns overflow → `O2` or `O1`.
4. Mixed Latin/Arabic (CO₂, ATP, intervals) can reverse → wrap in `«L:…»`.
5. Root sign must be the mirrored Arabic form; check zoomed preview of any figure/expression with √.
6. Verify every page count and look at the overview before zipping.
