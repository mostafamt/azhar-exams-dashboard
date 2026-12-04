// Pure statistics over the content tree (docs/stats-plan.md). No Firebase imports, so
// tests/stats.test.js can run it under plain node; hence the explicit .js extensions.
import { REGION_NAMES } from './governorates.js'
import { sortItems } from './sortItems.js'

// The six Azhar grades, in school order; a grade missing from the tree is reported.
export const EXPECTED_GRADES = [
  { id: 'first-preparatory', name: 'الصف الأول الإعدادي' },
  { id: 'second-preparatory', name: 'الصف الثاني الإعدادي' },
  { id: 'third-preparatory', name: 'الصف الثالث الإعدادي' },
  { id: 'first-secondary', name: 'الصف الأول الثانوي' },
  { id: 'second-secondary', name: 'الصف الثاني الثانوي' },
  { id: 'third-secondary', name: 'الصف الثالث الثانوي' },
]

export const KIND_LABELS = {
  round: 'دور',
  sample: 'نموذج',
  region: 'محافظة',
  booklet: 'كتيب',
  other: 'أخرى',
}

// The exams sit in late spring/summer, so hijri year H falls in gregorian H + 579 (as the import script)
const HIJRI_OFFSET = 579

// What kind of paper an exam is, from the ids scripts/import-exam-pdfs.mjs produces.
// { kind: 'round', round: 'first'|'second' } | { kind: 'sample' }
// | { kind: 'region', term, region } | { kind: 'booklet' } | { kind: 'other' }, each with `year`.
// The year comes from the `year` field when set, so hijri and gregorian exams compare.
export function parseExamId(id, data = {}) {
  const fieldYear = Number.isInteger(data.year) ? data.year : null
  let m = id.match(/^(\d{4})-(first|second)$/)
  if (m) return { kind: 'round', round: m[2], year: fieldYear ?? Number(m[1]) }
  m = id.match(/^(\d{4})h-(first|second)-round$/)
  if (m) return { kind: 'round', round: m[2], year: fieldYear ?? Number(m[1]) + HIJRI_OFFSET }
  m = id.match(/^(\d{4})-azhar-sample(?:-\d+)?$/)
  if (m) return { kind: 'sample', year: fieldYear ?? Number(m[1]) }
  m = id.match(/^(\d{4})-(first|second)-term-([a-z]+(?:-[a-z]+)*)$/)
  if (m && REGION_NAMES[m[3]]) return { kind: 'region', term: m[2], region: m[3], year: fieldYear ?? Number(m[1]) }
  m = id.match(/^booklet-(\d{4})$/)
  if (m) return { kind: 'booklet', year: fieldYear ?? Number(m[1]) }
  return { kind: 'other', year: fieldYear }
}

// A Firestore Timestamp, a Date or nothing → Date | null
function toDate(value) {
  if (!value) return null
  if (value instanceof Date) return value
  return typeof value.toDate === 'function' ? value.toDate() : null
}

// Rebuilds grades → sections → subjects → exams from flat collection-group results.
// Each input is a list of { path: 'grades/g/sections/s/…', data }.
export function buildTree({ grades, sections, subjects, exams }) {
  const node = ({ path, data }, extra) => ({ id: path.split('/').at(-1), ...data, ...extra })
  const parentPath = (path) => path.split('/').slice(0, -2).join('/')
  const byParent = (docs) => Map.groupBy(docs, (d) => parentPath(d.path))

  const examsOf = byParent(exams)
  const subjectsOf = byParent(subjects)
  const sectionsOf = byParent(sections)

  return sortItems(
    grades.map((g) =>
      node(g, {
        sections: sortItems(
          (sectionsOf.get(g.path) ?? []).map((s) =>
            node(s, {
              subjects: sortItems(
                (subjectsOf.get(s.path) ?? []).map((sub) =>
                  node(sub, {
                    exams: sortItems(
                      (examsOf.get(sub.path) ?? []).map((e) => {
                        const exam = node(e)
                        return {
                          ...exam,
                          ...parseExamId(exam.id, exam),
                          pages: exam.images?.length ?? 0,
                          answerPages: exam.answerImages?.length ?? 0,
                          createdAt: toDate(exam.createdAt),
                        }
                      }),
                    ),
                  }),
                ),
              ),
            }),
          ),
        ),
      }),
    ),
  )
}

// Exams stored under a subject (or section/grade) document that doesn't exist: the app can't reach
// them. Returns the id paths [gradeId, sectionId, subjectId, examId].
export function orphanExams({ grades, sections, subjects, exams }) {
  const known = new Set([...grades, ...sections, ...subjects].map((d) => d.path))
  const ancestors = (path) => {
    const parts = path.split('/')
    return [2, 4, 6].map((n) => parts.slice(0, n).join('/'))
  }
  return exams
    .filter((e) => !ancestors(e.path).every((p) => known.has(p)))
    .map((e) => e.path.split('/').filter((_, i) => i % 2 === 1))
}

// Every subject with its grade and section, in tree order.
export function flattenSubjects(tree) {
  return tree.flatMap((grade) =>
    grade.sections.flatMap((section) => section.subjects.map((subject) => ({ grade, section, subject }))),
  )
}

// Counts for one subject's exams.
export function subjectStats(subject) {
  const exams = subject.exams
  const years = exams.map((e) => e.year).filter(Number.isInteger)
  const count = (pred) => exams.filter(pred).length
  const dates = exams.map((e) => e.createdAt).filter(Boolean)
  return {
    exams: exams.length,
    // Everything except the booklet (and unknown ids) is a real past paper
    real: count((e) => e.kind !== 'booklet' && e.kind !== 'other'),
    pages: exams.reduce((sum, e) => sum + e.pages, 0),
    answerPages: exams.reduce((sum, e) => sum + e.answerPages, 0),
    withAnswers: count((e) => e.answerPages > 0),
    firstYear: years.length ? Math.min(...years) : null,
    lastYear: years.length ? Math.max(...years) : null,
    firstRounds: count((e) => e.kind === 'round' && e.round === 'first'),
    secondRounds: count((e) => e.kind === 'round' && e.round === 'second'),
    samples: count((e) => e.kind === 'sample'),
    regions: new Set(exams.filter((e) => e.kind === 'region').map((e) => e.region)).size,
    lastAdded: dates.length ? new Date(Math.max(...dates)) : null,
  }
}

// Totals over the whole tree, and per grade/section.
export function summarize(tree) {
  const rows = flattenSubjects(tree).map((row) => ({ ...row, stats: subjectStats(row.subject) }))
  const total = (list, key) => list.reduce((sum, r) => sum + r.stats[key], 0)
  const sections = tree.flatMap((grade) =>
    grade.sections.map((section) => {
      const own = rows.filter((r) => r.section === section)
      return {
        grade,
        section,
        subjects: own.length,
        exams: total(own, 'exams'),
        pages: total(own, 'pages'),
        thin: own.filter((r) => r.stats.real === 0).length,
      }
    }),
  )
  return {
    grades: tree.length,
    sections: sections.length,
    subjects: rows.length,
    exams: total(rows, 'exams'),
    pages: total(rows, 'pages'),
    answerPages: total(rows, 'answerPages'),
    withAnswers: total(rows, 'withAnswers'),
    // Subjects with nothing but the booklet (or nothing at all)
    thin: rows.filter((r) => r.stats.real === 0).length,
    rows,
    sectionRows: sections,
  }
}

// A grade's papers are per governorate (preparatory, second secondary) when any of its exams is.
export function usesRegions(grade) {
  return grade.sections.some((s) => s.subjects.some((sub) => sub.exams.some((e) => e.kind === 'region')))
}

export function yearRange(from, to) {
  return from <= to ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : []
}

// Year × round coverage for the grades whose papers are national rounds (third secondary).
// rows: [{ grade, section, subject, cells: { [year]: { first, second } }, missing }]
export function roundGrid(tree, years) {
  return flattenSubjects(tree.filter((g) => !usesRegions(g))).map(({ grade, section, subject }) => {
    const has = (year, round) =>
      subject.exams.some((e) => e.kind === 'round' && e.round === round && e.year === year)
    const cells = Object.fromEntries(years.map((y) => [y, { first: has(y, 'first'), second: has(y, 'second') }]))
    const missing = years.flatMap((y) =>
      ['first', 'second'].filter((round) => !cells[y][round]).map((round) => ({ year: y, round })),
    )
    return { grade, section, subject, cells, missing }
  })
}

// The (year, term) pairs a grade has governorate papers for, the best-covered first (that's the
// one worth completing; a year with only the nationwide paper shouldn't be the default).
export function regionPeriods(grade) {
  const counts = new Map()
  for (const s of grade.sections)
    for (const sub of s.subjects)
      for (const e of sub.exams)
        if (e.kind === 'region') counts.set(`${e.year}|${e.term}`, (counts.get(`${e.year}|${e.term}`) ?? 0) + 1)
  return [...counts]
    .map(([k, count]) => {
      const [year, term] = k.split('|')
      return { year: Number(year), term, count }
    })
    .sort((a, b) => b.count - a.count || b.year - a.year || a.term.localeCompare(b.term))
}

// Governorate coverage of one grade for one (year, term).
// rows: [{ section, subject, has: Set<slug>, missing: [slug] }]
export function regionGrid(grade, { year, term }, regions) {
  return grade.sections.flatMap((section) =>
    section.subjects.map((subject) => {
      const has = new Set(
        subject.exams
          .filter((e) => e.kind === 'region' && e.year === year && e.term === term)
          .map((e) => e.region),
      )
      return { section, subject, has, missing: regions.filter((r) => !has.has(r)) }
    }),
  )
}

// Problems worth fixing. Each: { type, message, ids } where ids address the node in the app.
// `orphans` comes from orphanExams().
export function dataChecks(tree, orphans = []) {
  const checks = []
  const add = (type, message, ids) => checks.push({ type, message, ids })
  for (const ids of orphans) {
    add('orphan', `امتحان بلا مادة: ${ids.join(' / ')} (المادة محذوفة أو لم تُنشأ، فلا يظهر في الموقع)`, null)
  }
  const present = new Set(tree.map((g) => g.id))
  for (const g of EXPECTED_GRADES) {
    if (!present.has(g.id)) add('missing-grade', `${g.name} غير موجود`, null)
  }
  for (const grade of tree) {
    const gName = grade.name || grade.id
    if (grade.sections.length === 0) add('empty', `${gName}: لا توجد أقسام`, [grade.id])
    for (const section of grade.sections) {
      const sName = `${gName} / ${section.name || section.id}`
      const sectionIds = [grade.id, section.id]
      if (section.subjects.length === 0) add('empty', `${sName}: لا توجد مواد`, sectionIds)
      const subjectIds = new Set(section.subjects.map((s) => s.id))
      for (const subject of section.subjects) {
        const name = `${sName} / ${subject.name || subject.id}`
        const ids = [...sectionIds, subject.id]
        if (subject.exams.length === 0) add('empty', `${name}: لا توجد امتحانات`, ids)
        if (!subject.categoryId) add('no-category', `${name}: بدون تصنيف`, ids)
        // Language subjects come in pairs (chemistry / chemistry-lang)
        if (subject.id.endsWith('-lang') && !subjectIds.has(subject.id.slice(0, -'-lang'.length))) {
          add('twin', `${name}: لا توجد المادة العربية المقابلة (${subject.id.slice(0, -'-lang'.length)})`, ids)
        }
        for (const exam of subject.exams) {
          const examName = `${name} / ${exam.name || exam.id}`
          const examIds = [...ids, exam.id]
          if (exam.pages === 0) add('no-pages', `${examName}: بدون صفحات`, examIds)
          if (!Number.isInteger(exam.year)) add('no-year', `${examName}: بدون سنة`, examIds)
          if (exam.kind === 'other') add('odd-id', `${examName}: معرّف غير معتاد (${exam.id})`, examIds)
        }
      }
    }
  }
  return checks
}

export const CHECK_LABELS = {
  orphan: 'امتحانات بلا مادة',
  'missing-grade': 'صفوف غير موجودة',
  empty: 'عناصر فارغة',
  twin: 'مواد لغات بلا مقابل',
  'no-pages': 'امتحانات بدون صفحات',
  'no-year': 'امتحانات بدون سنة',
  'odd-id': 'معرّفات غير معتادة',
  'no-category': 'مواد بدون تصنيف',
}
