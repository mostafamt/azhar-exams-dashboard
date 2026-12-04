import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { ImageGrid } from '../components/ImageGrid'
import { ImageUploader } from '../components/ImageUploader'
import { ImageViewer } from '../components/ImageViewer'
import { Empty, ErrorMessage, Loading } from '../components/Status'
import { useDocument } from '../hooks/useDocument'
import { useIsAdmin } from '../hooks/useIsAdmin'
import { useRouteIds } from '../hooks/useRouteIds'
import { PAGE_SETS, TERM_LABELS } from '../lib/paths'

// ?tab= value → what the tab shows (docs/answer-sheets-plan.md §4)
const TABS = {
  exam: { field: 'images', label: PAGE_SETS.images.label },
  answers: { field: 'answerImages', label: PAGE_SETS.answerImages.label },
  compare: { field: null, label: 'مقارنة' },
}

const pagesLabel = (n) => (n === 1 ? 'صفحة' : n === 2 ? 'صفحتان' : `${n} صفحات`)

export function ExamPage() {
  const ids = useRouteIds()
  const { data: exam, loading, error } = useDocument(ids)
  const isAdmin = useIsAdmin()
  const [searchParams, setSearchParams] = useSearchParams()
  const images = exam?.images ?? []
  const answers = exam?.answerImages ?? []

  // Compare needs answers; an unknown or unavailable tab falls back to the exam
  const requested = searchParams.get('tab')
  const tab = requested === 'answers' || (requested === 'compare' && answers.length > 0) ? requested : 'exam'
  const counts = { exam: images.length, answers: answers.length }

  function selectTab(next) {
    // A new tab starts with no page open (?page= belongs to the previous tab's grid)
    setSearchParams(next === 'exam' ? {} : { tab: next })
  }

  const field = TABS[tab].field
  const pages = field === 'answerImages' ? answers : images

  return (
    <>
      <Breadcrumbs ids={ids} />
      <header className="page-header">
        <h1>{exam?.name || ids.at(-1)}</h1>
        <span className="card-meta">
          {[exam?.year, TERM_LABELS[exam?.term], images.length > 0 && `${images.length} صفحة`]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </header>
      {loading ? (
        <Loading variant="images" />
      ) : error ? (
        <ErrorMessage error={error} />
      ) : !exam ? (
        <Empty>هذا الامتحان غير موجود</Empty>
      ) : (
        <>
          <nav className="tabs" aria-label="أقسام الامتحان">
            {Object.entries(TABS)
              .filter(([key]) => key !== 'compare' || answers.length > 0)
              .map(([key, { label }]) => (
                <button
                  key={key}
                  type="button"
                  className={key === tab ? 'tab active' : 'tab'}
                  aria-current={key === tab ? 'page' : undefined}
                  onClick={() => selectTab(key)}
                >
                  {label}
                  {key in counts && <span className="tab-count">{counts[key]}</span>}
                </button>
              ))}
          </nav>

          {tab === 'compare' ? (
            <CompareView images={images} answers={answers} />
          ) : (
            <>
              {/* Keyed per page set so switching tabs starts fresh; the keys must differ from
                  each other too, as siblings sharing a key get duplicated by React */}
              {isAdmin && <ImageUploader key={`uploader-${field}`} examIds={ids} field={field} />}
              {pages.length === 0 ? (
                <Empty>
                  {field === 'answerImages' ? 'لا يوجد نموذج إجابة لهذا الامتحان بعد' : 'لا توجد صور لهذا الامتحان بعد'}
                </Empty>
              ) : (
                <ImageGrid key={`grid-${field}`} examIds={ids} images={pages} isAdmin={isAdmin} field={field} />
              )}
            </>
          )}
        </>
      )}
    </>
  )
}

// The exam and its answer sheet side by side, each scrolling on its own: answer sheets rarely
// line up page for page with the exam. On phones one column shows at a time; the other stays
// laid out (only hidden), so each keeps its scroll position when switching.
function CompareView({ images, answers }) {
  const [shown, setShown] = useState('images') // the visible column on phones
  const [viewer, setViewer] = useState(null) // { field, index }
  const sets = { images, answerImages: answers }

  return (
    <>
      <button
        type="button"
        className="compare-switch"
        onClick={() => setShown((s) => (s === 'images' ? 'answerImages' : 'images'))}
      >
        <ArrowLeftRight size={18} aria-hidden="true" />
        {shown === 'images' ? 'عرض الإجابة' : 'عرض الامتحان'}
      </button>
      <div className="compare">
        {Object.entries(sets).map(([field, list]) => (
          <section
            key={field}
            className={`compare-column${field === shown ? ' shown' : ''}`}
            aria-label={PAGE_SETS[field].label}
          >
            <h2>
              {PAGE_SETS[field].label} <span className="card-meta">{pagesLabel(list.length)}</span>
            </h2>
            <ol className="compare-pages">
              {list.map((image, i) => (
                <li key={image.id}>
                  <button
                    type="button"
                    onClick={() => setViewer({ field, index: i })}
                    aria-label={`عرض ${PAGE_SETS[field].label}، صفحة ${i + 1}`}
                  >
                    <img
                      src={image.url}
                      alt={`${PAGE_SETS[field].label}، صفحة ${i + 1}`}
                      width={image.width}
                      height={image.height}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                  <span className="page-number">{i + 1}</span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {viewer && (
        <ImageViewer
          images={sets[viewer.field]}
          index={viewer.index}
          onIndexChange={(index) => setViewer((v) => ({ ...v, index }))}
          onClose={() => setViewer(null)}
        />
      )}
    </>
  )
}
