import { useCallback, useEffect, useState } from 'react'
import {
  collection,
  collectionGroup,
  getCountFromServer,
  getDocs,
  query,
  where,
} from 'firebase/firestore'
import { db } from '../firebase'
import { MCQ_ITEMS_PATH } from '../lib/questions'
import { buildTree, orphanExams } from '../lib/stats'

const docs = (snapshot) => snapshot.docs.map((d) => ({ path: d.ref.path, data: d.data() }))

async function count(q) {
  return (await getCountFromServer(q)).data().count
}

// Students per section, keyed "gradeId/sectionId". Admin-only reads; a failure (e.g. a missing
// index) only hides these numbers, so it never breaks the page.
async function studentCounts(tree) {
  const users = collection(db, 'users')
  const sections = tree.flatMap((g) => g.sections.map((s) => [g.id, s.id]))
  const results = await Promise.allSettled([
    count(query(users, where('role', '==', 'student'))),
    ...sections.map(([g, s]) => count(query(users, where('gradeId', '==', g), where('sectionId', '==', s)))),
  ])
  const value = (r) => (r.status === 'fulfilled' ? r.value : null)
  return {
    total: value(results[0]),
    bySection: Object.fromEntries(sections.map(([g, s], i) => [`${g}/${s}`, value(results[i + 1])])),
  }
}

// The whole content tree read once (4 queries, ~300 docs; see docs/stats-plan.md §3), plus counts.
// One-shot rather than live: `reload` fetches again.
export function useStats({ withStudents = false } = {}) {
  const [state, setState] = useState({ data: null, loading: true, error: null })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [grades, sections, subjects, exams, questions] = await Promise.all([
          getDocs(collection(db, 'grades')),
          getDocs(collectionGroup(db, 'sections')),
          getDocs(collectionGroup(db, 'subjects')),
          getDocs(collectionGroup(db, 'exams')),
          count(collection(db, MCQ_ITEMS_PATH)),
        ])
        const flat = {
          grades: docs(grades),
          sections: docs(sections),
          subjects: docs(subjects),
          exams: docs(exams),
        }
        const tree = buildTree(flat)
        const students = withStudents ? await studentCounts(tree) : null
        if (!cancelled) setState({ data: { tree, orphans: orphanExams(flat), questions, students }, loading: false, error: null })
      } catch (error) {
        if (!cancelled) setState({ data: null, loading: false, error })
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [version, withStudents])

  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }))
    setVersion((v) => v + 1)
  }, [])

  return { ...state, reload }
}

// Light counts for the home-page strip: aggregation queries only, no documents read.
export function useStatsSummary(enabled) {
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    Promise.all([
      count(collectionGroup(db, 'exams')),
      count(collectionGroup(db, 'subjects')),
      count(collection(db, MCQ_ITEMS_PATH)),
    ])
      .then(([exams, subjects, questions]) => {
        if (!cancelled) setSummary({ exams, subjects, questions })
      })
      // The strip is a convenience; on error it just doesn't show
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [enabled])

  return enabled ? summary : null
}
