// Imports a folder of exam PDFs as exams of one subject, like the dashboard's PDF upload does:
// each page is rendered (pdftoppm), shrunk to ≤2000px WebP (ImageMagick), uploaded to Cloudinary
// through the unsigned preset, and the exam doc is created with its `images` in page order.
//
// File names must look like (subject_order_…; the order number sets the exam's `order`):
//   كيمياء_01_الدور_الأول_1446هـ.pdf          → 1446h-first-round   (hijri year)
//   نحو_01_الدور_الأول_2025م.pdf              → 2025-first          (gregorian year)
//   نحو_23_نموذج_تجريبي_موقع_الأزهر_2022م.pdf → 2022-azhar-sample   (-1, -2… when a year has several)
//
//   node --env-file=.env scripts/import-exam-pdfs.mjs pdfs third-secondary/scientific/chemistry
//   ACCESS_TOKEN=… node --env-file=.env scripts/import-exam-pdfs.mjs pdfs third-secondary/scientific/chemistry --write
//
// ACCESS_TOKEN is an OAuth token of a project owner (e.g. from the Firebase CLI login). An exam
// whose id already exists is skipped, so the script can be re-run after a failure.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [dir, target] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const WRITE = process.argv.includes('--write')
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

// booklet-2026 is order 1, so file 01 gets order 2
function parseName(file) {
  const name = file.normalize('NFC')
  let m = name.match(/^[^_]+_(\d+)_الدور_(الأول|الثاني)_(\d{4})(هـ|م)\.pdf$/)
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
      order: Number(order) + 1,
    }
  }
  m = name.match(/^[^_]+_(\d+)_نموذج_تجريبي_موقع_الأزهر_(\d{4})م\.pdf$/)
  if (m) {
    const [, order, y] = m
    return {
      file,
      id: `${y}-azhar-sample`,
      name: `نموذج تجريبي (موقع الأزهر) ${y}`,
      year: Number(y),
      term: null,
      order: Number(order) + 1,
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

async function exists(path) {
  const res = await fetch(`${API}/${path}`)
  if (res.status === 404) return false
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`)
  return true
}

// Renders every page to a ≤2000px WebP; returns the file paths in page order.
function renderPages(pdf, outDir) {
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

for (const [name, value] of Object.entries({ VITE_FIREBASE_PROJECT_ID: PROJECT, VITE_CLOUDINARY_CLOUD_NAME: CLOUD, VITE_CLOUDINARY_UPLOAD_PRESET: PRESET })) {
  if (!value) throw new Error(`Missing ${name} in .env`)
}
if (!(await exists(SUBJECT_PATH))) throw new Error(`${SUBJECT_PATH} does not exist`)
const token = process.env.ACCESS_TOKEN
if (WRITE && !token) throw new Error('ACCESS_TOKEN is not set')

const parsed = readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).sort().map(parseName)
const exams = numberDuplicates(parsed)
if (new Set(exams.map((e) => e.id)).size !== exams.length) throw new Error('two files map to the same exam id')

let failed = 0
for (const exam of exams) {
  const label = `${exam.id}  ${exam.name}  (year ${exam.year}, term ${exam.term}, order ${exam.order})`
  if (await exists(`${SUBJECT_PATH}/exams/${exam.id}`)) {
    console.log(`skip    ${label}: already exists`)
    continue
  }
  if (!WRITE) {
    console.log(`create  ${label}  ← ${exam.file}`)
    continue
  }
  const work = mkdtempSync(join(tmpdir(), 'exam-pdf-'))
  try {
    const pages = renderPages(join(dir, exam.file), work)
    const folder = `${ROOT_FOLDER}/exams/${gradeId}/${sectionId}/${subjectId}/${exam.id}`
    const images = []
    for (const page of pages) images.push(await upload(page, folder))
    await createExam(exam, images, token)
    console.log(`created ${label}: ${images.length} pages`)
  } catch (error) {
    failed++
    console.error(`FAILED  ${label}: ${error.message}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
if (!WRITE) console.log('\nDry run; pass --write (with ACCESS_TOKEN) to import.')
if (failed) process.exit(1)
