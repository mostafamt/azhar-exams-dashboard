# Statistics (الإحصائيات): Implementation Plan

> Status: **live** (2026-12-03). Collection-group rules deployed. The §8 questions were settled with the
> defaults: admin only, `/stats` plus an admin strip on the home page, years 2020–2025 (adjustable on the
> page), the booklet doesn't count as a past paper, no curriculum list, `2025-dummy` and `kind` left as they are.
>
> Changes from the draft:
> - The governorate grid is transposed: governorates are rows and subjects are columns, because
>   rotated Arabic headers were unreadable. The period it opens on is the one with the most papers,
>   not the newest (2nd prep's 2026 has only the nationwide paper).
> - A new check, **exams with no subject**: `third-secondary/scientific/physics/exams/booklet-2026`
>   exists while its subject document doesn't, so the app can't reach it.
> - The `-lang` twin check only runs one way (a `-lang` subject without its Arabic subject); the
>   reverse would flag every Arabic-only subject.

Goal: a page that shows **how much content the dashboard holds and what is still missing**. It covers
exam counts per grade, section and subject, the years and rounds each subject covers, the
governorates each preparatory paper covers, and data problems to fix (empty subjects, exams with no
pages, odd ids…). Admins use it to decide which PDFs to import next.

---

## 1. Where it lives

**Recommended: a new page `/stats` («الإحصائيات»)**, linked from the navbar for admins only, plus a
small summary strip on the home page for admins.

- The home page (`LevelPage` with no ids) is the grade list that students browse. A full report
  there would push the grades below the fold, so the home page only gets one row of tiles
  ("242 امتحان · 50 مادة · 1,9xx صفحة · 12 مادة بلا امتحانات") linking to `/stats`.
- `stats` becomes a static route in `App.jsx`, next to `login` and `question-bank`. Static routes
  win over `:gradeId`, so `stats` can never be used as a grade id. That's fine, because grade ids
  look like `third-secondary`.

## 2. Snapshot of today's data (2026-12-03)

I read the live tree to see what the page has to handle. These are the findings it should surface
automatically:

| Finding | Detail |
|---|---|
| Totals | 4 grades, 6 sections, 50 subjects, **242 exams** |
| Missing grades | `first-preparatory` and `first-secondary` don't exist (the tree has 2nd/3rd prep, 2nd/3rd secondary) |
| Thin subjects | **27 of 44** third-secondary subjects have only `booklet-2026` (e.g. English, French, fiqh ×4, biology, history) |
| Deep subjects | `literary/nahw` 29, `scientific/nahw` 32 (2015–2025, both rounds plus samples), `chemistry` 19 (1438–1446هـ) |
| Missing rounds | e.g. `pure-math`, `hadith`, `geography`, `balagha` have الدور الأول 2025 but not الدور الثاني 2025; `sarf` has 2024 only |
| Language twins | `scientific/physics-lang` exists but there is **no `scientific/physics`** (every other `-lang` subject has a twin) |
| Governorate gaps | 2nd-prep `quran-tajweed` covers 11 governorates for 2025, while `tafsir-hadith` covers 18; 3rd-prep subjects have 9–10 for 2026 |
| Odd ids | `scientific/balagha/2025-dummy` (named «نموذج تجريبي 2025»); other samples use `YYYY-azhar-sample` |
| Two year systems | chemistry uses hijri ids (`1446h-first-round`), everything else gregorian. The page must compare them by the `year` field, not the id |

## 3. Loading the data

### 3.1 Recommended: collection-group queries (4 reads, about 300 documents)

```js
getDocs(collectionGroup(db, 'grades'))    // 4
getDocs(collectionGroup(db, 'sections'))  // 6
getDocs(collectionGroup(db, 'subjects'))  // 50
getDocs(collectionGroup(db, 'exams'))     // 242
```

Each document's `ref.path` gives its parent ids (`grades/g/sections/s/subjects/sub/exams/e`), so the
tree is rebuilt in memory. The page uses one-shot `getDocs`, not live `onSnapshot` (≈300 listeners'
worth of data for a report nobody watches change). A «تحديث» button reloads it.

**Rules change needed.** `match /grades/{path=**}` does not authorize collection-group queries,
because such a query can span paths outside `/grades`. Add:

```
// Collection-group reads for the statistics page (docs/stats-plan.md)
match /{path=**}/exams/{examId}       { allow read: if true; }
match /{path=**}/subjects/{subjectId} { allow read: if true; }
match /{path=**}/sections/{sectionId} { allow read: if true; }
```

These grant nothing new: the same documents are already public under `/grades/{path=**}`.
(Collection-group indexes for a plain unfiltered read are automatic.)

### 3.2 Alternative: walk the tree

Walk the tree with `getDocs` level by level: 1 + 4 + 6 + 50 ≈ **61 queries**, the same ~300
document reads, and no rules change. It's simpler to ship, but slower (sequential round trips).
Only worth it if we'd rather not touch the rules.

### 3.3 Not now: stored counters

A Cloud Function keeping `stats/summary` up to date would make the page 1 read. At ~300 documents
that isn't needed, so this stays a later option if the tree grows past a few thousand exams.

### 3.4 Other counts

| Count | Source | Notes |
|---|---|---|
| Questions in the bank | `getCountFromServer(collection(db, MCQ_ITEMS_PATH))` | 1 aggregation read |
| Students / admins | `getCountFromServer(query(users, where('role','==',…)))` | admins only (rules already allow admin reads of `users`) |
| Students per grade/section | `users` grouped by `gradeId`/`sectionId` | shows where students are vs. where the exams are (see §4.5) |

## 4. What the page shows

### 4.1 Summary tiles

Exams · pages (sum of `images.length`) · subjects · subjects with no real exam (only the booklet or
nothing) · questions in the bank · students. Each tile links to the section below that explains it.

### 4.2 Per grade/section table

| الصف / القسم | المواد | الامتحانات | الصفحات | مواد بلا امتحانات |
|---|---|---|---|---|

### 4.3 Per subject table (sortable, filter by grade/section/category)

| المادة | الامتحانات | السنوات | الدور الأول | الدور الثاني | نماذج | محافظات | آخر إضافة |
|---|---|---|---|---|---|---|---|
| النحو (علمي) | 32 | 2015–2025 | 11 | 11 | 9 | — | 2026-11-… |

The subject name links to its page. Rows with only the booklet are highlighted.

### 4.4 «الناقص»: missing exams

This is the core of the feature. "Missing" depends on the kind of paper, so there are two views:

**a) Third secondary: year × round grid per subject.** Rows are subjects, columns are years
(default 2020–2025, adjustable), and each cell shows الدور الأول / الدور الثاني as ✓ or –. Hijri
exams count toward their gregorian `year` (1446هـ → 2025, as the import script stores it).
Samples and the booklet are shown as badges, not counted as rounds.

**b) Preparatory / second secondary: governorate grid per subject and term.** Rows are subjects,
columns are the 21 governorates (same list as `scripts/import-exam-pdfs.mjs`, moved to
`src/lib/governorates.js` so both share it), filtered to one year and term. Each cell is ✓ or –.
`azhar-institutes` (nationwide) gets its own column.

Each grid ends with a «ناقص: N» count per row and a «نسخ القائمة» button that copies the missing
list as text, e.g. `رياضيات بحتة — الدور الثاني 2025`. This is handy for collecting the next PDFs.

### 4.5 Data checks («تنبيهات»)

A list of problems, each linking to the item:

- Grades with no sections, sections with no subjects, subjects with no exams
- Exams with 0 pages, or missing `year`
- Subjects with no `categoryId` (shown under «أخرى»)
- A `-lang` subject without its twin, or the reverse (finds the missing `physics`)
- Exam ids that don't match a known pattern (finds `2025-dummy`)
- Expected grades that don't exist (`first-preparatory`, `first-secondary`), from a fixed list of
  the 6 Azhar grades
- Optionally, grades/sections that have students but few exams (where content is most needed)

## 5. Recognising exam kinds

There is no `kind` field, so it is derived from the id. The patterns are the ones the import script
produces, plus the booklet:

| Kind | Id pattern | Example |
|---|---|---|
| round | `YYYY-(first\|second)` or `YYYYh-(first\|second)-round` | `2025-second`, `1446h-first-round` |
| sample | `YYYY-azhar-sample(-N)` | `2018-azhar-sample-2` |
| governorate | `YYYY-(first\|second)-term-<slug>` | `2025-first-term-giza` |
| booklet | `booklet-YYYY` | `booklet-2026` |
| other | anything else | `2025-dummy` |

The year comes from the `year` field when present and from the id otherwise. All of this lives in
one pure module, so it can be unit-tested and reused (§6).

## 6. Files

| File | Change |
|---|---|
| `src/lib/stats.js` | **new**, pure functions: `parseExamId`, `buildTree(docs)`, `summarize`, `roundGrid`, `governorateGrid`, `dataChecks` |
| `src/lib/governorates.js` | **new**, governorate list (slug → Arabic), shared with the import script |
| `src/hooks/useStats.js` | **new**, the 4 collection-group reads plus the counts, `{ data, loading, error, reload }` |
| `src/pages/StatsPage.jsx` | **new**, tiles, tables, grids, checks (admin only; others see `Empty`) |
| `src/components/StatTiles.jsx` | **new**, also used by the home-page strip |
| `src/App.jsx` | `stats` route |
| `src/components/Navbar.jsx` | «الإحصائيات» link when `isAdmin` |
| `src/pages/LevelPage.jsx` | summary strip on the home page for admins |
| `src/App.css` | grid/table styles (RTL, horizontal scroll for the governorate grid on phones) |
| `firestore.rules` | collection-group read rules (§3.1) |
| `scripts/import-exam-pdfs.mjs` | import governorates from `src/lib/governorates.js` |
| `tests/stats.test.js` | **new**, `node --test` for `src/lib/stats.js` (no emulator) |
| `tests/rules.test.js` | collection-group read allowed for everyone |

## 7. Steps

1. `src/lib/stats.js` + `governorates.js` + unit tests, run against a JSON dump of today's data
   (must reproduce the §2 findings).
2. Rules change and rules test; deploy rules (`npm run deploy:rules`).
3. `useStats` + `StatsPage` with tiles, the per-subject table and data checks.
4. The missing-exam grids (§4.4), with copy-to-clipboard.
5. Navbar link and the home-page strip.
6. Optional: student counts per grade/section (§3.4) and the "needs content" check.

## 8. Open questions

1. **Who sees it?** Admin only (recommended), or a public coverage view for students too? Student
   counts stay admin-only either way.
2. **Page or home?** Separate `/stats` plus an admin strip on home (recommended), or the full report
   on the home page?
3. **Year range for "missing rounds":** default 2020–2025? Nahw goes back to 2015 and chemistry to
   1438هـ (2017).
4. **Does the booklet count?** Should a subject with only `booklet-2026` count as "has exams"? (Plan:
   no, it is flagged as thin.)
5. **Expected subjects per section:** is the list of subjects in Firestore complete, or should the
   page check against a fixed curriculum list (e.g. to flag the missing `physics`)? The plan only
   uses the `-lang` twin heuristic.
6. **`2025-dummy`:** rename it to `2025-azhar-sample` to match the other samples?
7. **Store a `kind` field** on exams at import time instead of parsing ids? Cleaner, but needs a
   one-off backfill of the 242 existing exams.
