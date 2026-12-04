import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, Copy, RotateCcw } from 'lucide-react'
import { Link } from 'react-router'
import { StatTiles } from '../components/StatTiles'
import { Empty, ErrorMessage, Loading } from '../components/Status'
import { useAuth } from '../hooks/useAuth'
import { useStats } from '../hooks/useStats'
import { GOVERNORATES, REGION_NAMES, SECTORS } from '../lib/governorates'
import { routeFor, TERM_LABELS } from '../lib/paths'
import {
  CHECK_LABELS,
  dataChecks,
  regionGrid,
  regionPeriods,
  roundGrid,
  summarize,
  usesRegions,
  yearRange,
} from '../lib/stats'

const ROUND_LABELS = { first: 'الدور الأول', second: 'الدور الثاني' }
const REGIONS = [...Object.values(GOVERNORATES), ...Object.values(SECTORS)]
// Default window for "missing rounds" (docs/stats-plan.md §8.3)
const DEFAULT_YEARS = { from: 2020, to: 2025 }

const nameOf = (node) => node.name || node.id
const formatDate = (date) =>
  date?.toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) ?? '—'
const yearsLabel = ({ firstYear, lastYear }) =>
  firstYear === null ? '—' : firstYear === lastYear ? String(firstYear) : `${firstYear}–${lastYear}`

// الإحصائيات: what the dashboard holds and what is missing. Admins only.
export function StatsPage() {
  const { loading, isAdmin } = useAuth()
  if (loading) return <Loading />
  if (!isAdmin) return <Empty>هذه الصفحة للمشرفين فقط</Empty>
  return <StatsReport />
}

function StatsReport() {
  const { data, loading, error, reload } = useStats({ withStudents: true })

  return (
    <>
      <header className="page-header">
        <h1>الإحصائيات</h1>
        <button type="button" onClick={reload} disabled={loading}>
          <RotateCcw size={18} aria-hidden="true" />
          تحديث
        </button>
      </header>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorMessage error={error} />
      ) : (
        <Report data={data} />
      )}
    </>
  )
}

function Report({ data: { tree, orphans, questions, students } }) {
  const summary = summarize(tree)
  const checks = dataChecks(tree, orphans)
  const real = checks.filter((c) => c.type !== 'no-category')

  return (
    <div className="stats">
      <StatTiles
        tiles={[
          { label: 'امتحان', value: summary.exams, to: '#subjects' },
          { label: 'صفحة', value: summary.pages.toLocaleString('en') },
          {
            label: 'امتحان له نموذج إجابة',
            value: summary.withAnswers,
            to: '#subjects',
            hint: `من ${summary.exams} · ${summary.answerPages} صفحة إجابة`,
          },
          { label: 'مادة', value: summary.subjects, to: '#sections', hint: `في ${summary.sections} أقسام` },
          { label: 'مادة بلا امتحانات سابقة', value: summary.thin, to: '#subjects', hint: 'الكتيب فقط أو لا شيء' },
          { label: 'سؤال في البنك', value: questions, to: '/question-bank' },
          { label: 'طالب', value: students?.total },
          { label: 'تنبيه', value: real.length, to: '#checks' },
        ]}
      />
      <SectionsTable summary={summary} students={students} />
      <SubjectsTable rows={summary.rows} tree={tree} />
      <RoundCoverage tree={tree} />
      {tree.filter(usesRegions).map((grade) => (
        <RegionCoverage key={grade.id} grade={grade} />
      ))}
      <Checks checks={checks} />
    </div>
  )
}

function SectionsTable({ summary, students }) {
  return (
    <section className="stats-section" id="sections">
      <h2>حسب الصف والقسم</h2>
      <div className="table-wrap">
        <table className="stats-table">
          <thead>
            <tr>
              <th>الصف</th>
              <th>القسم</th>
              <th>المواد</th>
              <th>الامتحانات</th>
              <th>الصفحات</th>
              <th>مواد بلا امتحانات سابقة</th>
              <th>الطلاب</th>
            </tr>
          </thead>
          <tbody>
            {summary.sectionRows.map(({ grade, section, subjects, exams, pages, thin }) => (
              <tr key={`${grade.id}/${section.id}`}>
                <td>
                  <Link to={routeFor([grade.id])}>{nameOf(grade)}</Link>
                </td>
                <td>
                  <Link to={routeFor([grade.id, section.id])}>{nameOf(section)}</Link>
                </td>
                <td>{subjects}</td>
                <td>{exams}</td>
                <td>{pages.toLocaleString('en')}</td>
                <td className={thin ? 'warn' : undefined}>{thin}</td>
                <td>{students?.bySection[`${grade.id}/${section.id}`] ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const SUBJECT_COLUMNS = [
  { key: 'name', label: 'المادة', value: (r) => nameOf(r.subject) },
  { key: 'section', label: 'القسم', value: (r) => `${nameOf(r.grade)} ${nameOf(r.section)}` },
  { key: 'exams', label: 'الامتحانات', value: (r) => r.stats.exams },
  { key: 'years', label: 'السنوات', value: (r) => r.stats.firstYear ?? -1 },
  { key: 'first', label: 'الدور الأول', value: (r) => r.stats.firstRounds },
  { key: 'second', label: 'الدور الثاني', value: (r) => r.stats.secondRounds },
  { key: 'samples', label: 'نماذج', value: (r) => r.stats.samples },
  { key: 'regions', label: 'محافظات', value: (r) => r.stats.regions },
  { key: 'answers', label: 'بإجابة', value: (r) => r.stats.withAnswers },
  { key: 'pages', label: 'الصفحات', value: (r) => r.stats.pages },
  { key: 'lastAdded', label: 'آخر إضافة', value: (r) => r.stats.lastAdded?.getTime() ?? 0 },
]

function SubjectsTable({ rows, tree }) {
  const [gradeId, setGradeId] = useState('')
  const [thinOnly, setThinOnly] = useState(false)
  const [sort, setSort] = useState(null) // { key, dir: 1 | -1 }; null keeps tree order

  const column = SUBJECT_COLUMNS.find((c) => c.key === sort?.key)
  const shown = rows
    .filter((r) => (!gradeId || r.grade.id === gradeId) && (!thinOnly || r.stats.real === 0))
    .sort((a, b) => {
      if (!column) return 0
      const [x, y] = [column.value(a), column.value(b)]
      return sort.dir * (typeof x === 'string' ? x.localeCompare(y, 'ar') : x - y)
    })

  // Numbers sort largest first on the first click, names A→Z
  const toggle = (key) =>
    setSort((s) =>
      s?.key === key ? { key, dir: -s.dir } : { key, dir: key === 'name' || key === 'section' ? 1 : -1 },
    )

  return (
    <section className="stats-section" id="subjects">
      <h2>حسب المادة</h2>
      <div className="stats-toolbar">
        <label>
          الصف
          <select value={gradeId} onChange={(e) => setGradeId(e.target.value)}>
            <option value="">الكل</option>
            {tree.map((g) => (
              <option key={g.id} value={g.id}>
                {nameOf(g)}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={thinOnly} onChange={(e) => setThinOnly(e.target.checked)} />
          بلا امتحانات سابقة فقط
        </label>
        <span className="card-meta">{shown.length} مادة</span>
      </div>
      <div className="table-wrap">
        <table className="stats-table">
          <thead>
            <tr>
              {SUBJECT_COLUMNS.map(({ key, label }) => (
                <th key={key} aria-sort={sort?.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-button" onClick={() => toggle(key)}>
                    {label}
                    {sort?.key === key &&
                      (sort.dir === 1 ? <ArrowUp size={14} aria-hidden="true" /> : <ArrowDown size={14} aria-hidden="true" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ grade, section, subject, stats }) => (
              <tr key={`${grade.id}/${section.id}/${subject.id}`} className={stats.real === 0 ? 'thin' : undefined}>
                <td>
                  <Link to={routeFor([grade.id, section.id, subject.id])}>{nameOf(subject)}</Link>
                </td>
                <td className="muted">
                  {nameOf(grade)} · {nameOf(section)}
                </td>
                <td>{stats.exams}</td>
                <td>{yearsLabel(stats)}</td>
                <td>{stats.firstRounds || '—'}</td>
                <td>{stats.secondRounds || '—'}</td>
                <td>{stats.samples || '—'}</td>
                <td>{stats.regions || '—'}</td>
                <td>{stats.withAnswers ? `${stats.withAnswers}/${stats.exams}` : '—'}</td>
                <td>{stats.pages}</td>
                <td className="muted">{formatDate(stats.lastAdded)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function CopyButton({ text, label = 'نسخ القائمة' }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked (e.g. not https); nothing else to do
    }
  }
  return (
    <button type="button" onClick={copy} disabled={!text}>
      {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      {copied ? 'تم النسخ' : label}
    </button>
  )
}

function Mark({ ok, label }) {
  return (
    <span className={`mark ${ok ? 'ok' : 'missing'}`} title={`${label}: ${ok ? 'موجود' : 'ناقص'}`}>
      {ok ? '✓' : '–'}
    </span>
  )
}

function YearInput({ label, value, onChange }) {
  return (
    <label>
      {label}
      <input
        type="number"
        min="1990"
        max="2100"
        value={value}
        onChange={(e) => e.target.value && onChange(Number(e.target.value))}
      />
    </label>
  )
}

// Third secondary: which national rounds each subject has, year by year.
function RoundCoverage({ tree }) {
  const [years, setYears] = useState(DEFAULT_YEARS)
  const range = yearRange(years.from, years.to)
  const rows = roundGrid(tree, range)
  if (rows.length === 0) return null
  const missingTotal = rows.reduce((sum, r) => sum + r.missing.length, 0)
  const text = rows
    .flatMap((r) =>
      r.missing.map(
        (m) => `${nameOf(r.grade)} / ${nameOf(r.section)} / ${nameOf(r.subject)} — ${ROUND_LABELS[m.round]} ${m.year}`,
      ),
    )
    .join('\n')

  return (
    <section className="stats-section" id="missing-rounds">
      <h2>الناقص: امتحانات الدور الأول والثاني</h2>
      <p className="hint">
        لكل سنة علامتان: الدور الأول ثم الدور الثاني. سنوات الامتحانات الهجرية تُحسب بالسنة الميلادية المقابلة.
      </p>
      <div className="stats-toolbar">
        <YearInput label="من" value={years.from} onChange={(from) => setYears((y) => ({ ...y, from }))} />
        <YearInput label="إلى" value={years.to} onChange={(to) => setYears((y) => ({ ...y, to }))} />
        <span className="card-meta">ناقص: {missingTotal}</span>
        <CopyButton text={text} />
      </div>
      <div className="table-wrap">
        <table className="stats-table grid">
          <thead>
            <tr>
              <th>المادة</th>
              {range.map((y) => (
                <th key={y}>{y}</th>
              ))}
              <th>ناقص</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ grade, section, subject, cells, missing }) => (
              <tr key={`${grade.id}/${section.id}/${subject.id}`}>
                <td>
                  <Link to={routeFor([grade.id, section.id, subject.id])}>{nameOf(subject)}</Link>
                  <span className="muted"> · {nameOf(section)}</span>
                </td>
                {range.map((y) => (
                  <td key={y} className="marks">
                    <Mark ok={cells[y].first} label={`${ROUND_LABELS.first} ${y}`} />
                    <Mark ok={cells[y].second} label={`${ROUND_LABELS.second} ${y}`} />
                  </td>
                ))}
                <td className={missing.length ? 'warn' : undefined}>{missing.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// Preparatory / second secondary: which governorates each subject has, for one year and term.
function RegionCoverage({ grade }) {
  const periods = regionPeriods(grade)
  const [index, setIndex] = useState(0)
  const period = periods[index] ?? periods[0]
  const rows = regionGrid(grade, period, REGIONS)
  const showSection = grade.sections.length > 1
  const periodLabel = `${period.year} — ${TERM_LABELS[period.term] ?? period.term}`
  const text = rows
    .flatMap((r) =>
      r.missing.map(
        (slug) => `${nameOf(grade)} / ${nameOf(r.section)} / ${nameOf(r.subject)} — ${REGION_NAMES[slug]} ${periodLabel}`,
      ),
    )
    .join('\n')

  return (
    <section className="stats-section" id={`missing-${grade.id}`}>
      <h2>الناقص: محافظات {nameOf(grade)}</h2>
      <div className="stats-toolbar">
        <label>
          السنة والفصل
          <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {periods.map((p, i) => (
              <option key={`${p.year}-${p.term}`} value={i}>
                {p.year} — {TERM_LABELS[p.term] ?? p.term} ({p.count} امتحان)
              </option>
            ))}
          </select>
        </label>
        <CopyButton text={text} />
      </div>
      {/* Governorates as rows: a grade has only a few subjects, and the names stay readable */}
      <div className="table-wrap">
        <table className="stats-table grid">
          <thead>
            <tr>
              <th>المحافظة</th>
              {rows.map(({ section, subject }) => (
                <th key={`${section.id}/${subject.id}`} className="center">
                  <Link to={routeFor([grade.id, section.id, subject.id])}>{nameOf(subject)}</Link>
                  {showSection && <div className="muted">{nameOf(section)}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {REGIONS.map((slug) => (
              <tr key={slug}>
                <td>{REGION_NAMES[slug]}</td>
                {rows.map(({ section, subject, has }) => (
                  <td key={`${section.id}/${subject.id}`} className="marks">
                    <Mark ok={has.has(slug)} label={`${nameOf(subject)} — ${REGION_NAMES[slug]}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>ناقص</th>
              {rows.map(({ section, subject, missing }) => (
                <td key={`${section.id}/${subject.id}`} className={`center ${missing.length ? 'warn' : ''}`}>
                  {missing.length}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}

function Checks({ checks }) {
  const groups = Object.entries(CHECK_LABELS)
    .map(([type, label]) => ({ type, label, items: checks.filter((c) => c.type === type) }))
    .filter((g) => g.items.length > 0)

  return (
    <section className="stats-section" id="checks">
      <h2>تنبيهات</h2>
      {groups.length === 0 ? (
        <p className="status">لا توجد مشكلات</p>
      ) : (
        groups.map(({ type, label, items }) => (
          // «بدون تصنيف» is long and rarely urgent, so it starts closed
          <details key={type} className="check-group" open={type !== 'no-category'}>
            <summary>
              {label} <span className="badge">{items.length}</span>
            </summary>
            <ul>
              {items.map((c) => (
                <li key={c.message}>{c.ids ? <Link to={routeFor(c.ids)}>{c.message}</Link> : c.message}</li>
              ))}
            </ul>
          </details>
        ))
      )}
    </section>
  )
}
