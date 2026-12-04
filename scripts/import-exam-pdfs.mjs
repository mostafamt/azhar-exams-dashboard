// Imports a folder of exam PDFs as exams of one subject, like the dashboard's PDF upload does:
// each page is rendered to ≤2000px WebP (pdftoppm + ImageMagick, or pdf.js when they are not
// installed), uploaded to Cloudinary
// through the unsigned preset, and the exam doc is created with its `images` in page order.
//
// File names must look like (subject_order_…; the order number sets the exam's `order`):
//   كيمياء_01_الدور_الأول_1446هـ.pdf          → 1446h-first-round   (hijri year)
//   نحو_01_الدور_الأول_2025م.pdf              → 2025-first          (gregorian year)
//   نحو_23_نموذج_تجريبي_موقع_الأزهر_2022م.pdf → 2022-azhar-sample   (-1, -2… when a year has several)
//   نحو_أدبي_54_نموذج_تجريبي_2025م.pdf        → same («أدبي» and «موقع_الأزهر» are optional)
//   نحو_2ث_علمي_01_محافظة_القاهرة_2025م.pdf   → 2025-first-term-cairo (order 1; needs --term=first|second)
//   تفسير_وحديث_3ع_01_منطقة_القاهرة_2026م.pdf → same, named «منطقة القاهرة 2026» (Azhar region)
//   تفسير_وحديث_2ع_01_قطاع_المعاهد_الأزهرية_2026م.pdf → 2026-first-term-azhar-institutes (nationwide paper)
//
// An answer sheet is the exam's file name plus «_إجابة»; its pages are added to that exam's
// `answerImages` (docs/answer-sheets-plan.md). The exam must exist or be in the same folder:
//   نحو_01_الدور_الأول_2025م_إجابة.pdf        → answer sheet of 2025-first
//
// When the folder's numbering does not start at 01, pass its first number (--first=32 → order 2).
//
//   node --env-file=.env scripts/import-exam-pdfs.mjs pdfs third-secondary/scientific/chemistry
//   ACCESS_TOKEN=… node --env-file=.env scripts/import-exam-pdfs.mjs pdfs third-secondary/scientific/chemistry --write
//
// ACCESS_TOKEN is an OAuth token of a project owner (e.g. from the Firebase CLI login). An exam
// whose id already exists is skipped, so the script can be re-run after a failure.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { GOVERNORATES, SECTORS } from '../src/lib/governorates.js'

const [dir, target] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const WRITE = process.argv.includes('--write')
const FIRST = Number(process.argv.find((a) => a.startsWith('--first='))?.split('=')[1] ?? 1)
if (!Number.isInteger(FIRST)) throw new Error('--first must be a number')
const TERM = process.argv.find((a) => a.startsWith('--term='))?.split('=')[1]
if (TERM !== undefined && !['first', 'second'].includes(TERM)) throw new Error('--term must be first or second')
if (!dir || !target) throw new Error('usage: import-exam-pdfs.mjs <pdf-dir> <grade>/<section>/<subject> [--write]')
const [gradeId, sectionId, subjectId] = target.split('/')

const PROJECT = process.env.VITE_FIREBASE_PROJECT_ID
const CLOUD = process.env.VITE_CLOUDINARY_CLOUD_NAME
const PRESET = process.env.VITE_CLOUDINARY_UPLOAD_PRESET
const DB = `projects/${PROJECT}/databases/(default)/documents`
const API = `https://firestore.googleapis.com/v1/${DB}`
const SUBJECT_PATH = `grades/${gradeId}/sections/${sectionId}/subjects/${subjectId}`

// Same as src/lib/cloudinary.js and src/lib/pdfPages.js
const ROOT_FOLDER = 'azhar-exams'
const THUMB_TRANSFORM = 'c_limit,w_480,f_auto,q_auto'
const FULL_TRANSFORM = 'f_auto,q_auto'
const RENDER_LONG_SIDE = 2400
const MAX_SIDE = 2000

const ROUNDS = {
  'الأول': { hijriSlug: 'first-round', slug: 'first', term: null },
  'الثاني': { hijriSlug: 'second-round', slug: 'second', term: 'retake' },
}

const ANSWER_SUFFIX = /_إجابة(\.pdf)$/

// { …exam fields, file, answer }: an answer sheet parses like its exam, minus the suffix
function parseName(file) {
  const answer = ANSWER_SUFFIX.test(file.normalize('NFC'))
  const exam = parseExamName(answer ? file.normalize('NFC').replace(ANSWER_SUFFIX, '$1') : file)
  return { ...exam, file, answer }
}

// booklet-2026 is order 1, so the first file gets order 2
function parseExamName(file) {
  const name = file.normalize('NFC')
  let m = name.match(/^[^_\d]+(?:_[^_\d]+)*_(\d+)_الدور_(الأول|الثاني)_(\d{4})(هـ|م)\.pdf$/)
  if (m) {
    const [, order, round, y, era] = m
    const hijri = era === 'هـ'
    return {
      file,
      id: hijri ? `${y}h-${ROUNDS[round].hijriSlug}` : `${y}-${ROUNDS[round].slug}`,
      name: `الدور ${round} ${y}${hijri ? 'هـ' : ''}`,
      // The exams sit in late spring/summer, so hijri year H falls in gregorian H + 579 (1446 → 2025)
      year: hijri ? Number(y) + 579 : Number(y),
      term: ROUNDS[round].term,
      order: Number(order) - FIRST + 2,
    }
  }
  m = name.match(/^[^_\d]+(?:_[^_\d]+)*_(\d+)_نموذج_تجريبي(?:_موقع_الأزهر)?_(\d{4})م\.pdf$/)
  if (m) {
    const [, order, y] = m
    return {
      file,
      id: `${y}-azhar-sample`,
      name: `نموذج تجريبي (موقع الأزهر) ${y}`,
      year: Number(y),
      term: null,
      order: Number(order) - FIRST + 2,
    }
  }
  // The prefix may hold digits («2ث»), so the order is the number right before «محافظة», «منطقة» or «قطاع»
  m = name.match(/^.+_(\d+)_(محافظة|منطقة|قطاع)_(.+)_(\d{4})م\.pdf$/)
  if (m) {
    const [, order, kind, raw, y] = m
    const governorate = raw.replaceAll('_', ' ')
    const slug = (kind === 'قطاع' ? SECTORS : GOVERNORATES)[governorate]
    if (!slug) throw new Error(`unknown ${kind === 'قطاع' ? 'sector' : 'governorate'}: ${file}`)
    if (!TERM) throw new Error('governorate exams need --term=first|second')
    return {
      file,
      id: `${y}-${TERM}-term-${slug}`,
      name: `${kind} ${governorate} ${y}`,
      year: Number(y),
      term: TERM,
      order: Number(order),
    }
  }
  throw new Error(`unexpected file name: ${file}`)
}

// Several samples of one year: 2022-azhar-sample-1, -2… and «… 2022 (1)», «(2)»…
function numberDuplicates(exams) {
  const count = Map.groupBy(exams, (e) => e.id)
  const seen = new Map()
  return exams.map((e) => {
    if (count.get(e.id).length === 1) return e
    const n = (seen.get(e.id) ?? 0) + 1
    seen.set(e.id, n)
    return { ...e, id: `${e.id}-${n}`, name: `${e.name} (${n})` }
  })
}

// fetch, retried a few times on network errors (not on HTTP errors)
async function fetch(url, options, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await globalThis.fetch(url, options)
    } catch (error) {
      if (i >= tries) throw error
      await new Promise((resolve) => setTimeout(resolve, 3000 * i))
    }
  }
}

function encode(value) {
  if (value === null) return { nullValue: null }
  if (value instanceof Date) return { timestampValue: value.toISOString() }
  if (typeof value === 'string') return { stringValue: value }
  if (Number.isInteger(value)) return { integerValue: String(value) }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } }
}

// The document's REST fields, or null when it doesn't exist
async function getFields(path) {
  const res = await fetch(`${API}/${path}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`)
  return (await res.json()).fields ?? {}
}

async function exists(path) {
  return (await getFields(path)) !== null
}

function hasCommand(name, arg) {
  try {
    execFileSync(name, [arg], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const USE_POPPLER = hasCommand('pdftoppm', '-v') && hasCommand('magick', '-version')

async function renderPagesPdfjs(pdf, outDir) {
  const require = createRequire(import.meta.url)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { createCanvas } = require('@napi-rs/canvas')
  const root = dirname(require.resolve('pdfjs-dist/package.json')).split(sep).join('/')
  const doc = await getDocument({
    data: new Uint8Array(readFileSync(pdf)),
    cMapUrl: `${root}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${root}/standard_fonts/`,
    wasmUrl: `${root}/wasm/`,
    verbosity: 0,
  }).promise
  const paths = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) })
    const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
    const canvasContext = canvas.getContext('2d')
    canvasContext.fillStyle = 'white'
    canvasContext.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext, viewport, canvas }).promise
    const path = join(outDir, `p-${String(n).padStart(3, '0')}.webp`)
    writeFileSync(path, canvas.toBuffer('image/webp', 85))
    paths.push(path)
  }
  await doc.loadingTask.destroy()
  return paths
}

// Renders every page to a ≤2000px WebP; returns the file paths in page order.
async function renderPages(pdf, outDir) {
  if (!USE_POPPLER) return renderPagesPdfjs(pdf, outDir)
  execFileSync('pdftoppm', ['-png', '-scale-to', String(RENDER_LONG_SIDE), pdf, join(outDir, 'p')])
  return readdirSync(outDir)
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((png) => {
      const webp = join(outDir, png.replace(/\.png$/, '.webp'))
      execFileSync('magick', [join(outDir, png), '-background', 'white', '-flatten',
        '-resize', `${MAX_SIDE}x${MAX_SIDE}>`, '-quality', '85', webp])
      return webp
    })
}

async function upload(path, folder) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.append('file', new Blob([readFileSync(path)], { type: 'image/webp' }), `${id}.webp`)
  form.append('upload_preset', PRESET)
  form.append('folder', folder)
  form.append('public_id', id)
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: 'POST', body: form })
  const body = await res.json()
  if (!res.ok) throw new Error(`Cloudinary ${res.status}: ${body.error?.message ?? JSON.stringify(body)}`)
  const transformed = (t) => body.secure_url.replace('/image/upload/', `/image/upload/${t}/`)
  return {
    id,
    publicId: body.public_id,
    url: transformed(FULL_TRANSFORM),
    thumbUrl: transformed(THUMB_TRANSFORM),
    width: body.width,
    height: body.height,
    size: body.bytes,
    uploadedAt: new Date(),
  }
}

async function createExam(exam, images, token) {
  const res = await fetch(`${API.replace(/\/documents$/, '/documents:commit')}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [{
        update: {
          name: `${DB}/${SUBJECT_PATH}/exams/${exam.id}`,
          fields: encode({ name: exam.name, order: exam.order, year: exam.year, term: exam.term, images }).mapValue.fields,
        },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      }],
    }),
  })
  if (!res.ok) throw new Error(`commit ${exam.id}: ${res.status} ${await res.text()}`)
}

// Sets only `answerImages` on an existing exam; fails if the exam is gone.
async function addAnswers(exam, images, token) {
  const name = `${DB}/${SUBJECT_PATH}/exams/${exam.id}`
  const res = await fetch(`${API.replace(/\/documents$/, '/documents:commit')}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [{
        update: { name, fields: { answerImages: encode(images) } },
        updateMask: { fieldPaths: ['answerImages'] },
        currentDocument: { exists: true },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      }],
    }),
  })
  if (!res.ok) throw new Error(`commit answers ${exam.id}: ${res.status} ${await res.text()}`)
}

// Renders `exam.file`, uploads its pages to `folder` and returns their ExamImage list.
async function uploadPdf(exam, folder) {
  const work = mkdtempSync(join(tmpdir(), 'exam-pdf-'))
  try {
    const pages = await renderPages(join(dir, exam.file), work)
    const images = []
    for (const page of pages) images.push(await upload(page, folder))
    return images
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

for (const [name, value] of Object.entries({ VITE_FIREBASE_PROJECT_ID: PROJECT, VITE_CLOUDINARY_CLOUD_NAME: CLOUD, VITE_CLOUDINARY_UPLOAD_PRESET: PRESET })) {
  if (!value) throw new Error(`Missing ${name} in .env`)
}
if (!(await exists(SUBJECT_PATH))) throw new Error(`${SUBJECT_PATH} does not exist`)
const token = process.env.ACCESS_TOKEN
if (WRITE && !token) throw new Error('ACCESS_TOKEN is not set')

const parsed = readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).sort().map(parseName)
// Numbered apart: an exam and its answer sheet share one id
const exams = numberDuplicates(parsed.filter((e) => !e.answer))
const answers = numberDuplicates(parsed.filter((e) => e.answer))
for (const list of [exams, answers]) {
  if (new Set(list.map((e) => e.id)).size !== list.length) throw new Error('two files map to the same exam id')
}

let failed = 0
const label = (exam) => `${exam.id}  ${exam.name}  (year ${exam.year}, term ${exam.term}, order ${exam.order})`
const examFolder = (exam) => `${ROOT_FOLDER}/exams/${gradeId}/${sectionId}/${subjectId}/${exam.id}`

// Exams first, so an exam and its answer sheet can be imported in one run
for (const exam of exams) {
  if (await exists(`${SUBJECT_PATH}/exams/${exam.id}`)) {
    console.log(`skip    ${label(exam)}: already exists`)
    continue
  }
  if (!WRITE) {
    console.log(`create  ${label(exam)}  ← ${exam.file}`)
    continue
  }
  try {
    const images = await uploadPdf(exam, examFolder(exam))
    await createExam(exam, images, token)
    console.log(`created ${label(exam)}: ${images.length} pages`)
  } catch (error) {
    failed++
    console.error(`FAILED  ${label(exam)}: ${error.message}`)
  }
}

for (const answer of answers) {
  const fields = await getFields(`${SUBJECT_PATH}/exams/${answer.id}`)
  // In a dry run, an exam listed above as "create" doesn't exist yet but will
  const comingInThisRun = !WRITE && exams.some((e) => e.id === answer.id)
  if (!fields && !comingInThisRun) {
    failed++
    console.error(`FAILED  answers ${answer.id}: no such exam (import the exam first) ← ${answer.file}`)
    continue
  }
  if (fields?.answerImages?.arrayValue?.values?.length) {
    console.log(`skip    answers ${answer.id}: the exam already has an answer sheet`)
    continue
  }
  if (!WRITE) {
    console.log(`answers ${label(answer)}  ← ${answer.file}`)
    continue
  }
  try {
    const images = await uploadPdf(answer, `${examFolder(answer)}/answers`)
    await addAnswers(answer, images, token)
    console.log(`added   answers ${answer.id}: ${images.length} pages`)
  } catch (error) {
    failed++
    console.error(`FAILED  answers ${answer.id}: ${error.message}`)
  }
}
if (!WRITE) console.log('\nDry run; pass --write (with ACCESS_TOKEN) to import.')
if (failed) process.exit(1)
