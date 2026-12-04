# Answer Sheets (نموذج الإجابة): Implementation Plan

> Status: **dashboard built** (2026-12-04); the student app (§7) is still to do. The §9 questions
> were settled with the defaults: answers are public on the exam document (§1.1), side by side with
> tabs on phones, the `_إجابة` suffix, dashboard first, one answer sheet per exam. The optional rules
> check (§2) is deployed. The question-bank source picker (§6) was left as it is.

Goal: each exam can also have an **answer sheet**, a set of page images uploaded the same way as
the exam pages (images or a PDF). Students open the exam, solve it, then open the answer sheet
beside it to compare their answers.

---

## 1. Data model

### 1.1 Recommended: a second array on the exam document

```
grades/{g}/sections/{s}/subjects/{sub}/exams/{e}
  images:        ExamImage[]   ← the exam pages (unchanged)
  answerImages:  ExamImage[]   ← NEW: the answer-sheet pages, same shape, same order rules
```

`ExamImage` stays exactly as it is (`id, publicId, url, thumbUrl, width, height, size, uploadedAt`),
so the upload, compression, reorder, replace and delete code can be reused by passing the field
name.

Why on the same document:
- One read loads the exam and its answers, so the student app needs no extra query.
- Both arrays are small: 30 + 30 pages ≈ 20 KB, far below the 1 MiB document limit (PLAN.md §1.3).
- Deleting an exam deletes its answers too, with no extra cascade logic.
- Old app versions ignore the unknown field, so nothing breaks before they update.

A missing field or an empty array means "no answer sheet yet".

### 1.2 Alternative: separate document (only if answers must be locked)

```
.../exams/{e}/answers/sheet   { images: ExamImage[] }
```

Only worth it if answers must be **hidden from people who aren't signed in** (see §9.1). Exam
documents are public, so anything on them is public too; a separate document can get its own
read rule (`signedIn()`). The cost is an extra read, an extra delete step in `cascadeDelete.js`,
and more code. Note that even then the Cloudinary URLs themselves are public once someone has them.

### 1.3 Cloudinary folder

```
azhar-exams/exams/{grade}/{section}/{subject}/{exam}/answers/{id}
```

This is a subfolder of the exam's folder, so the existing upload preset (restricted to
`azhar-exams/`) accepts it with no Cloudinary changes.

## 2. Security rules

No change is required for §1.1. `match /grades/{path=**}` already lets admins write any field and
everyone read. Optionally, `validNode()` could also check that `answerImages`, when present, is a
list (`!('answerImages' in d) || d.answerImages is list`), with a rules test.

## 3. Dashboard: library

`src/lib/examImages.js` becomes field-aware:

| Today | After |
|---|---|
| `updateImages(examIds, change)` | `updateImages(examIds, field, change)`; the transaction reads and writes `field` |
| `uploadExamImages(examIds, sources, onProgress)` | `uploadExamImages(examIds, sources, onProgress, { field })` |
| `reorderExamImages`, `deleteExamImage`, `replaceExamImage` | same, plus `field` |
| folder `examStoragePrefix(examIds)` | `+ '/answers'` when `field === 'answerImages'` |

`field` defaults to `'images'`, so every current caller keeps working unchanged. A small constant
keeps the two names in one place:

```js
// src/lib/paths.js
export const PAGE_SETS = {
  images: { label: 'الامتحان', folder: '' },
  answerImages: { label: 'نموذج الإجابة', folder: 'answers' },
}
```

## 4. Dashboard: exam page UI

### 4.1 Tabs

`ExamPage.jsx` gets two tabs under the title:

```
[ الامتحان (8 صفحات) ]  [ نموذج الإجابة (3 صفحات) ]  [ مقارنة ]
```

- The tab lives in the URL (`?tab=answers`), like the open page already does (`?page=3`), so a
  link can open the answers directly and the back button works.
- **الامتحان**: today's view, unchanged.
- **نموذج الإجابة**: the same `ImageUploader` + `ImageGrid` + `ImageViewer`, bound to
  `answerImages`. Admins upload images or a PDF, reorder, replace and delete pages exactly as for
  the exam. With no answers yet, students see «لا يوجد نموذج إجابة لهذا الامتحان بعد».
- **مقارنة**: §4.2. It is hidden when there are no answers.

`ImageUploader`, `ImageGrid` and `ImageViewer` take a `field` prop (default `'images'`). Nothing
else changes in them.

### 4.2 Compare view («مقارنة»)

Two columns side by side, **exam on the right, answers on the left** (RTL reading order), each
scrolling **independently**. Answer sheets rarely line up page for page with the exam (often 2–3
pages for an 8-page exam), so the columns are not linked.

- Each column shows its pages stacked at full column width, with a page number on each.
- Clicking a page opens the existing full-screen viewer for that set.
- On phones (< 760px), two columns are too narrow. The view becomes the two tabs with a sticky
  switch button («عرض الإجابة» / «عرض الامتحان») that **remembers the scroll position of each**, so
  a student can flip back and forth while keeping their place.

### 4.3 Exam cards

Exam cards in the subject list (`LevelPage` → `Cards`) add «· نموذج إجابة» to the meta line when
`answerImages` is non-empty, so students can see which exams have answers before opening them.

## 5. Importing answer PDFs (`scripts/import-exam-pdfs.mjs`)

Answer PDFs follow the exam file name plus a `_إجابة` suffix:

```
نحو_01_الدور_الأول_2025م.pdf          → exam pages      (2025-first)
نحو_01_الدور_الأول_2025م_إجابة.pdf    → answer pages    (2025-first, answerImages)
```

- The script strips `_إجابة` before parsing, so the exam id comes out the same.
- For an answer file it **updates** the existing exam (`currentDocument: { exists: true }`, an
  `updateMask` of `answerImages` only, so nothing else is touched). Pages upload to the `answers/`
  subfolder.
- Exam and answer files can sit in `pdfs/` together. Exams are processed first, so a new exam and
  its answers can be imported in one run.
- Skip rules: an exam that already has answers is skipped (as an existing exam is today). An
  answer file whose exam doesn't exist is reported as an error, not created.
- The dry run shows answers as `answers 2025-first  الدور الأول 2025 ← …_إجابة.pdf`.

## 6. Things that must change with it

| Place | Why |
|---|---|
| `scripts/cleanup-cloudinary.mjs` | **Critical.** It deletes every Cloudinary file not listed in an exam's `images`. Without counting `answerImages` too, the next cleanup run would **delete every answer sheet**. Must ship in the same change. |
| `src/lib/cascadeDelete.js` + `ConfirmDeleteDialog` | The delete summary counts pages; it should count answer pages too ("8 صور + 3 صور إجابة"). Deletion itself needs no change (same document). |
| `src/lib/stats.js` + `/stats` | A «نموذج إجابة» column in the subject table (exams with answers / total), a tile "امتحانات بلا نموذج إجابة", and pages counted separately. |
| `src/components/SourceImagePicker.jsx` | Question bank: optionally let admins pick the source image from the answer sheet too (useful for finding the correct choice). Not required. |

## 7. Student app (`../azhar-exams`, separate repo)

The student app is where most students will compare, so it needs the same feature. This is
planned here but built in that repo:

- `src/data/content.ts`: `answerImages?: ExamImage[]` on `Exam`.
- Exam screen (`[examId].tsx`): a segmented control at the top, «الأسئلة | الإجابة», shown only
  when `answerImages` has pages. It switches which list the `FlatList` renders, **keeping each
  side's scroll position and zoom**, so flipping is instant. On tablets and the web (wide screens),
  an optional side-by-side mode like §4.2.
- The page viewer modal already takes an image list, so it works for answers as-is.
- Exam card: a small «إجابة» badge when answers exist.

## 8. Steps

1. `examImages.js` field support + `PAGE_SETS`, with every current caller unchanged (default `'images'`).
2. **`cleanup-cloudinary.mjs` counts `answerImages`** (before any answer is uploaded).
3. Exam page tabs + `field` prop through `ImageUploader` / `ImageGrid` / `ImageViewer`.
4. Compare view (§4.2) and the exam-card hint (§4.3).
5. Delete-dialog counts and stats-page columns.
6. Import script `_إجابة` support; test with one real exam and its answer PDF.
7. Optional rules check for `answerImages` + rules test.
8. Student app changes (§7), in its repo.

## 9. Open questions

1. **Who can see answers?** (a) Public, like the exam pages (recommended, simplest, §1.1).
   (b) Signed-in students only, which needs the separate document in §1.2. (c) Public, but behind a
   «إظهار الإجابة» button so students try first. That's a UI nudge, not security, and works with
   (a) or (b).
2. **Compare layout:** side by side with independent scrolling, plus tabs on phones (recommended),
   or tabs only?
3. **File naming for answer PDFs:** is the `_إجابة` suffix OK, or do your answer files already
   come with a different name pattern?
4. **Student app now or later?** Build the dashboard part first and the app right after
   (recommended), or both together?
5. **One answer sheet per exam?** The plan assumes one (the official model answer). If there can
   be more than one (e.g. official plus a teacher's worked solution), `answerImages` would become a
   list of named sets.
6. **Booklets (`booklet-2026`):** do they have answer sheets too? The design supports it; this only
   affects which "missing answers" the stats page reports.
