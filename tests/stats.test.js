// Run with: npm run test:stats (pure functions, no emulator)
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTree,
  dataChecks,
  orphanExams,
  parseExamId,
  regionGrid,
  regionPeriods,
  roundGrid,
  summarize,
  yearRange,
} from '../src/lib/stats.js'

const doc = (path, data = {}) => ({ path, data })
const SEC = 'grades/third-secondary/sections/scientific'
const PREP = 'grades/second-preparatory/sections/general'
const page = [{ id: 'p' }]

const tree = buildTree({
  grades: [doc('grades/second-preparatory', { order: 0 }), doc('grades/third-secondary', { order: 1 })],
  sections: [doc(PREP), doc(SEC)],
  subjects: [
    doc(`${SEC}/subjects/chemistry`, { categoryId: 'science' }),
    doc(`${SEC}/subjects/physics-lang`, { categoryId: 'science-lang' }),
    doc(`${SEC}/subjects/balagha`, { categoryId: 'arabic' }),
    doc(`${PREP}/subjects/quran`, { categoryId: 'sharia' }),
  ],
  exams: [
    doc(`${SEC}/subjects/chemistry/exams/1446h-first-round`, { year: 2025, images: page, answerImages: [...page, ...page] }),
    doc(`${SEC}/subjects/chemistry/exams/1446h-second-round`, { year: 2025, images: page }),
    doc(`${SEC}/subjects/chemistry/exams/booklet-2026`, { year: 2026, images: [...page, ...page] }),
    doc(`${SEC}/subjects/physics-lang/exams/booklet-2026`, { year: 2026, images: page }),
    doc(`${SEC}/subjects/balagha/exams/2025-dummy`, { year: 2025, images: [] }),
    doc(`${PREP}/subjects/quran/exams/2025-first-term-cairo`, { year: 2025, images: page }),
    doc(`${PREP}/subjects/quran/exams/2025-first-term-giza`, { year: 2025, images: page }),
  ],
})

describe('parseExamId', () => {
  test('recognises every id the import script produces', () => {
    assert.deepEqual(parseExamId('2025-second'), { kind: 'round', round: 'second', year: 2025 })
    assert.deepEqual(parseExamId('1446h-first-round'), { kind: 'round', round: 'first', year: 2025 })
    assert.deepEqual(parseExamId('2018-azhar-sample-2'), { kind: 'sample', year: 2018 })
    assert.deepEqual(parseExamId('2025-first-term-kafr-el-sheikh'), {
      kind: 'region', term: 'first', region: 'kafr-el-sheikh', year: 2025,
    })
    assert.deepEqual(parseExamId('2026-first-term-azhar-institutes'), {
      kind: 'region', term: 'first', region: 'azhar-institutes', year: 2026,
    })
    assert.deepEqual(parseExamId('booklet-2026'), { kind: 'booklet', year: 2026 })
  })

  test('the year field wins over the id; unknown ids are "other"', () => {
    assert.equal(parseExamId('1446h-first-round', { year: 2024 }).year, 2024)
    assert.deepEqual(parseExamId('2025-dummy', { year: 2025 }), { kind: 'other', year: 2025 })
    assert.deepEqual(parseExamId('2025-first-term-atlantis'), { kind: 'other', year: null })
  })
})

describe('summaries', () => {
  test('counts exams, pages and thin subjects', () => {
    const s = summarize(tree)
    assert.equal(s.grades, 2)
    assert.equal(s.subjects, 4)
    assert.equal(s.exams, 7)
    assert.equal(s.pages, 7)
    // physics-lang (booklet only) and balagha (unknown id only)
    assert.equal(s.thin, 2)
    const chemistry = s.rows.find((r) => r.subject.id === 'chemistry').stats
    assert.equal(chemistry.real, 2)
    assert.equal(chemistry.firstYear, 2025)
    assert.equal(chemistry.lastYear, 2026)
    assert.equal(chemistry.withAnswers, 1)
    assert.equal(chemistry.answerPages, 2)
    assert.equal(s.withAnswers, 1)
    // Answer pages are counted apart from exam pages
    assert.equal(s.pages, 7)
  })
})

describe('missing exams', () => {
  test('round grid compares hijri exams by gregorian year', () => {
    const rows = roundGrid(tree, yearRange(2024, 2025))
    // Only third secondary: its papers are rounds, not governorates
    assert.deepEqual(rows.map((r) => r.subject.id).sort(), ['balagha', 'chemistry', 'physics-lang'])
    const chemistry = rows.find((r) => r.subject.id === 'chemistry')
    assert.deepEqual(chemistry.cells[2025], { first: true, second: true })
    assert.deepEqual(chemistry.missing, [
      { year: 2024, round: 'first' },
      { year: 2024, round: 'second' },
    ])
  })

  test('governorate grid per grade and period', () => {
    const prep = tree[0]
    assert.deepEqual(regionPeriods(prep), [{ year: 2025, term: 'first', count: 2 }])
    const [quran] = regionGrid(prep, { year: 2025, term: 'first' }, ['cairo', 'giza', 'qena'])
    assert.deepEqual(quran.missing, ['qena'])
  })
})

describe('dataChecks', () => {
  test('flags missing grades, lone -lang subjects, empty pages and odd ids', () => {
    const types = dataChecks(tree).map((c) => `${c.type}:${c.ids?.at(-1) ?? ''}`)
    assert.ok(types.includes('missing-grade:'))
    assert.ok(types.includes('twin:physics-lang'))
    assert.ok(types.includes('no-pages:2025-dummy'))
    assert.ok(types.includes('odd-id:2025-dummy'))
    assert.ok(!types.some((t) => t.startsWith('twin:chemistry')))
  })
})

test('orphanExams finds exams whose subject document is gone', () => {
  const flat = {
    grades: [doc('grades/g')],
    sections: [doc('grades/g/sections/s')],
    subjects: [doc('grades/g/sections/s/subjects/a')],
    exams: [doc('grades/g/sections/s/subjects/a/exams/e1'), doc('grades/g/sections/s/subjects/physics/exams/booklet-2026')],
  }
  const orphans = orphanExams(flat)
  assert.deepEqual(orphans, [['g', 's', 'physics', 'booklet-2026']])
  assert.equal(dataChecks(buildTree(flat), orphans).filter((c) => c.type === 'orphan').length, 1)
})

test('yearRange', () => {
  assert.deepEqual(yearRange(2023, 2025), [2023, 2024, 2025])
  assert.deepEqual(yearRange(2025, 2023), [])
})
